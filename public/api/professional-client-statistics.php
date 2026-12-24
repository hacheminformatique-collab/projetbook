<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

bookili_require_method('GET');

const CLIENT_ACTIVITY = "FROM appointments b
    INNER JOIN salon_clients sc ON sc.salon_id = b.salon_id AND sc.client_id = b.client_id AND sc.deleted_at IS NULL
    INNER JOIN salon_clients main ON main.salon_id = sc.salon_id
        AND main.client_id = COALESCE(sc.merged_into, sc.client_id) AND main.deleted_at IS NULL";
const CLIENT_SALES = CLIENT_ACTIVITY . "
    INNER JOIN cash_sales cs ON cs.appointment_id = b.id AND cs.salon_id = b.salon_id AND cs.voided_at IS NULL";
const CLIENT_VISITS = "WHERE b.salon_id = ? AND b.status = 'confirmed'
    AND b.starts_at >= ? AND b.starts_at < ? AND b.ends_at <= ?";

function bookili_client_ranking(PDO $pdo, array $period): array
{
    $metric = $_GET['metric'] ?? 'total';
    $join = '';
    if ($metric === 'visits') {
        $amount = 'COUNT(DISTINCT DATE(b.starts_at))';
        $where = CLIENT_VISITS;
        $period[] = bookili_now()->format('Y-m-d H:i:s');
    } else {
        $where = "WHERE b.salon_id = ? AND b.status = 'confirmed' AND cs.recorded_at >= ? AND cs.recorded_at < ?";
        if ($metric === 'total') {
            $amount = 'SUM(cs.total_dzd)';
        } elseif ($metric === 'services' || $metric === 'products') {
            $amount = 'SUM(l.quantity * l.unit_price_dzd)';
            $join = 'INNER JOIN cash_sale_lines l ON l.sale_id = cs.id AND l.item_kind = ?';
            array_unshift($period, $metric === 'services' ? 'service' : 'product');
        } else {
            bookili_json_response(422, ['error' => 'Classement client invalide.']);
        }
    }
    $statement = $pdo->prepare(
        "SELECT c.account_id AS id, c.first_name, c.last_name, $amount AS amount " . CLIENT_SALES . "
         INNER JOIN client_profiles c ON c.account_id = main.client_id
         $join $where
         GROUP BY c.account_id, c.first_name, c.last_name HAVING amount > 0
         ORDER BY amount DESC, c.last_name, c.first_name, c.account_id LIMIT 100"
    );
    $statement->execute($period);
    $rows = $statement->fetchAll();
    foreach ($rows as &$row) $row['amount'] = (int) $row['amount'];
    return ['rows' => $rows];
}

function bookili_new_clients(PDO $pdo, array $period, int $page): array
{
    $source = $_GET['source'] ?? 'all';
    if (!in_array($source, ['all', 'online', 'salon', 'unknown'], true)) {
        bookili_json_response(422, ['error' => 'Origine du premier rendez-vous invalide.']);
    }
    // Find each first date across the full grouped history, then break ties before filtering the origin.
    $dates = "SELECT main.client_id, MIN(b.starts_at) AS first_start " . CLIENT_ACTIVITY . "
              WHERE b.salon_id = ? AND b.status = 'confirmed' GROUP BY main.client_id";
    $sql = "FROM (
                SELECT main.client_id, MIN(b.id) AS first_id " . CLIENT_ACTIVITY . "
                INNER JOIN ($dates) d ON d.client_id = main.client_id AND d.first_start = b.starts_at
                WHERE b.salon_id = ? AND b.status = 'confirmed' AND b.starts_at >= ? AND b.starts_at < ?
                GROUP BY main.client_id
            ) firsts
            INNER JOIN appointments b ON b.id = firsts.first_id
            INNER JOIN client_profiles c ON c.account_id = firsts.client_id
            INNER JOIN accounts a ON a.id = b.client_id";
    $params = [$period[0], ...$period];
    if ($source === 'unknown') $sql .= ' WHERE b.booking_source IS NULL';
    elseif ($source !== 'all') {
        $sql .= ' WHERE b.booking_source = ?';
        $params[] = $source;
    }
    $count = $pdo->prepare("SELECT COUNT(*) $sql");
    $count->execute($params);
    $total = (int) $count->fetchColumn();
    $statement = $pdo->prepare(
        "SELECT c.account_id AS id, c.first_name, c.last_name, b.starts_at, b.booking_source,
                CASE WHEN b.booking_source = 'online' THEN UNIX_TIMESTAMP(a.created_at) END AS account_created
         $sql ORDER BY b.starts_at DESC, b.id DESC LIMIT 25 OFFSET " . (($page - 1) * 25)
    );
    $statement->execute($params);
    $rows = $statement->fetchAll();
    $now = bookili_now();
    foreach ($rows as &$row) {
        if ($row['account_created'] !== null) {
            $row['account_created'] = $now->setTimestamp((int) $row['account_created'])->format('Y-m-d');
        }
    }
    return ['rows' => $rows, 'total' => $total, 'hasMore' => $page * 25 < $total];
}

function bookili_visit_frequencies(PDO $pdo, array $period): array
{
    // Count each day once per category and also once overall, even for a multi-service visit.
    $statement = $pdo->prepare(
        "SELECT family, client_type, SUM(span_days) AS days_sum, SUM(gaps) AS gap_count
         FROM (
            SELECT IF(scope.overall, 'all', s.category) AS family, main.client_type, main.client_id,
                   DATEDIFF(MAX(b.starts_at), MIN(b.starts_at)) AS span_days,
                   COUNT(DISTINCT DATE(b.starts_at)) - 1 AS gaps " . CLIENT_SALES . "
            LEFT JOIN appointment_services d ON d.appointment_id = b.id
            INNER JOIN services s ON s.salon_id = b.salon_id AND s.id = COALESCE(d.service_id, b.service_id)
            CROSS JOIN (SELECT 0 AS overall UNION ALL SELECT 1) scope
            " . CLIENT_VISITS . "
            GROUP BY family, main.client_type, main.client_id
         ) visits GROUP BY family, client_type ORDER BY family <> 'all', family"
    );
    $statement->execute([...$period, bookili_now()->format('Y-m-d H:i:s')]);
    $groups = [];
    foreach ($statement as $item) {
        $family = $item['family'];
        foreach (['total', $item['client_type'] ?? 'unknown'] as $type) {
            $groups[$family][$type] ??= ['days' => 0, 'gaps' => 0];
            $groups[$family][$type]['days'] += (int) $item['days_sum'];
            $groups[$family][$type]['gaps'] += (int) $item['gap_count'];
        }
    }
    $rows = [];
    foreach ($groups as $family => $groupsByType) {
        $row = ['category' => $family];
        foreach ($groupsByType as $type => $sum) {
            $row[$type] = $sum['gaps'] ? round($sum['days'] / $sum['gaps'], 2) : null;
        }
        $rows[] = $row;
    }
    return ['rows' => $rows];
}

function bookili_client_locations(PDO $pdo, array $period): array
{
    $statement = $pdo->prepare(
        'SELECT main.wilaya_code AS wilaya, COUNT(DISTINCT main.client_id) AS clients '
        . CLIENT_SALES . ' ' . CLIENT_VISITS . '
         GROUP BY main.wilaya_code ORDER BY clients DESC, main.wilaya_code'
    );
    $statement->execute([...$period, bookili_now()->format('Y-m-d H:i:s')]);
    $rows = $statement->fetchAll();
    return ['rows' => $rows, 'total' => array_sum(array_column($rows, 'clients'))];
}

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['professional']);
    $salon = bookili_own_salon($pdo, (int) $account['id']);
    [$from, $to, $page] = bookili_report_period();
    $period = [$salon['id'], $from->format('Y-m-d'), $to->modify('+1 day')->format('Y-m-d')];
    $result = match ($_GET['view'] ?? 'ranking') {
        'ranking' => bookili_client_ranking($pdo, $period),
        'new' => bookili_new_clients($pdo, $period, $page),
        'frequency' => bookili_visit_frequencies($pdo, $period),
        'locations' => bookili_client_locations($pdo, $period),
        default => bookili_json_response(422, ['error' => 'Statistique client invalide.']),
    };
    bookili_json_response(200, $result);
} catch (Throwable $error) {
    bookili_database_error($error);
}
