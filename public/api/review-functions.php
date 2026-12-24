<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

const BOOKILI_REVIEW_REASONS = [
    'inappropriate' => 'Propos injurieux, menaçants, discriminatoires ou illicites',
    'spam' => 'Spam',
    'unrelated' => 'Avis sans rapport avec la prestation reçue dans cet établissement',
    'commercial' => 'Contenu publicitaire ou commercial',
];
const BOOKILI_REVIEW_CRITERIA = ['welcome', 'cleanliness', 'atmosphere', 'quality'];
const BOOKILI_REVIEW_SCORE = '(r.welcome + r.cleanliness + r.atmosphere + r.quality) / 4';
const BOOKILI_REVIEW_MEANS = 'COUNT(*) AS total, ROUND(AVG(' . BOOKILI_REVIEW_SCORE . '), 1) AS score,
    ROUND(AVG(r.welcome), 1) AS welcome, ROUND(AVG(r.cleanliness), 1) AS cleanliness,
    ROUND(AVG(r.atmosphere), 1) AS atmosphere, ROUND(AVG(r.quality), 1) AS quality';
const BOOKILI_REVIEW_FROM = " FROM appointment_reviews r
    INNER JOIN appointments b ON b.id = r.appointment_id AND b.status = 'confirmed' AND b.booking_source = 'online'
    INNER JOIN accounts a ON a.id = b.client_id AND a.role = 'client' AND a.status = 'active' ";
const BOOKILI_PUBLIC_REVIEW_SELECT = 'SELECT b.salon_id, ' . BOOKILI_REVIEW_MEANS . BOOKILI_REVIEW_FROM .
    "WHERE r.status = 'approved'";

function bookili_review_scores(array $row): array
{
    $ratings = [];
    foreach (BOOKILI_REVIEW_CRITERIA as $key) $ratings[$key] = (int) $row[$key];
    return ['ratings' => $ratings, 'score' => array_sum($ratings) / 4, 'comment' => $row['review_text'],
        'reply' => $row['salon_reply']];
}

function bookili_review_metrics(array $row): array
{
    $row['total'] = (int) $row['total'];
    foreach (['score', 'minimum', 'maximum', ...BOOKILI_REVIEW_CRITERIA] as $field) {
        if (isset($row[$field])) $row[$field] = (float) $row[$field];
    }
    return $row;
}

function bookili_review_summaries(PDO $pdo, array $salonIds): array
{
    if (!$salonIds) return [];
    $ids = implode(',', array_fill(0, count($salonIds), '?'));
    $statement = $pdo->prepare(BOOKILI_PUBLIC_REVIEW_SELECT . " AND b.salon_id IN ($ids) GROUP BY b.salon_id");
    $statement->execute($salonIds);
    $summaries = [];
    foreach ($statement as $row) {
        $id = $row['salon_id'];
        unset($row['salon_id']);
        $summaries[$id] = bookili_review_metrics($row);
    }
    return $summaries;
}

function bookili_review_alert(PDO $pdo, int $salonId): array
{
    $statement = $pdo->prepare('SELECT COUNT(*) AS total, SUM(r.revision > 1) AS edited' . BOOKILI_REVIEW_FROM .
        "WHERE b.salon_id = ? AND r.status = 'pending' AND r.submitted_at > ?");
    $statement->execute([$salonId, bookili_now()->modify('-7 days')->format('Y-m-d H:i:s')]);
    $row = $statement->fetch();
    return ['pendingCount' => (int) $row['total'], 'editedCount' => (int) $row['edited']];
}

function bookili_client_reviews(PDO $pdo, int $clientId, array $ids): array
{
    $marks = implode(',', array_fill(0, count($ids), '?'));
    // Clients can post from their history before the evening invitation. A delivered invitation gives them seven full days.
    $statement = $pdo->prepare(
        "SELECT b.id, b.starts_at, b.service_name, s.name AS salon_name,
                DATE_ADD(COALESCE((SELECT MAX(n.sent_at) FROM notification_outbox n
                    WHERE n.appointment_id = b.id AND n.kind = 'review_invitation' AND n.status = 'sent'), b.ends_at),
                    INTERVAL 7 DAY) AS deadline,
                r.status, r.revision, r.welcome, r.cleanliness, r.atmosphere, r.quality, r.review_text,
                r.salon_reply, r.rejection_reason, r.submitted_at
         FROM appointments b INNER JOIN salons s ON s.id = b.salon_id
         LEFT JOIN appointment_reviews r ON r.appointment_id = b.id
         WHERE b.client_id = ? AND b.id IN ($marks) AND b.booking_source = 'online'
           AND b.status = 'confirmed' AND b.ends_at <= ?"
    );
    $statement->execute([$clientId, ...$ids, bookili_now()->format('Y-m-d H:i:s')]);
    $instant = bookili_now();
    $now = $instant->format('Y-m-d H:i:s');
    $cutoff = $instant->modify('-7 days')->format('Y-m-d H:i:s');
    $reviews = [];
    foreach ($statement as $row) {
        $canEdit = $row['deadline'] > $now && (!$row['status'] || ($row['status'] === 'pending' && $row['submitted_at'] > $cutoff));
        if (!$canEdit && !$row['status']) continue;
        $reviews[$row['id']] = [
            'salonName' => $row['salon_name'], 'startsAt' => $row['starts_at'], 'serviceName' => $row['service_name'],
            'status' => $row['status'], 'version' => (int) $row['revision'], 'canEdit' => $canEdit,
            'deadline' => $row['deadline'], 'submittedAt' => $row['submitted_at'],
            'reason' => BOOKILI_REVIEW_REASONS[$row['rejection_reason']] ?? null,
        ] + ($row['status'] ? bookili_review_scores($row) : []);
    }
    return $reviews;
}

function bookili_review_statistics(PDO $pdo, int $salonId): array
{
    [$from, $to] = bookili_report_period();
    $include = $_GET['includeRejected'] ?? '0';
    if (!in_array($include, ['0', '1'], true)) bookili_json_response(422, ['error' => 'Filtre des avis invalide.']);
    $parameters = [$salonId, $from->format('Y-m-d'), $to->modify('+1 day')->format('Y-m-d')];
    $scope = ' WHERE b.salon_id = ? AND r.submitted_at >= ? AND r.submitted_at < ? AND '
        . ($include === '1' ? "r.status IN ('approved', 'rejected')" : "r.status = 'approved'");
    $metrics = BOOKILI_REVIEW_MEANS . ', MIN(' . BOOKILI_REVIEW_SCORE . ') AS minimum, MAX('
        . BOOKILI_REVIEW_SCORE . ') AS maximum' . BOOKILI_REVIEW_FROM;
    $staff = $pdo->prepare(
        "SELECT b.staff_id AS id, COALESCE(m.name, 'Non attribué') AS name, $metrics
         LEFT JOIN staff_members m ON m.id = b.staff_id AND m.salon_id = b.salon_id
         $scope GROUP BY b.staff_id, m.name ORDER BY total DESC, name, b.staff_id"
    );
    $staff->execute($parameters);
    // Join the saved breakdown only here: a combined appointment still counts once for its collaborator.
    $services = $pdo->prepare(
        "SELECT v.id, v.name, $metrics
         INNER JOIN appointment_services i ON i.appointment_id = b.id
         INNER JOIN services v ON v.id = i.service_id AND v.salon_id = b.salon_id
         $scope GROUP BY v.id, v.name ORDER BY total DESC, v.name, v.id"
    );
    $services->execute($parameters);
    return ['staff' => array_map('bookili_review_metrics', $staff->fetchAll()),
        'services' => array_map('bookili_review_metrics', $services->fetchAll())];
}

function bookili_review_list(PDO $pdo, string $view, ?int $salonId): array
{
    $page = bookili_id($_GET['page'] ?? 1);
    $order = match ($_GET['sort'] ?? ($view === 'pending' || $view === 'escalated' ? 'oldest' : 'newest')) {
        'oldest' => 'r.submitted_at, r.appointment_id',
        'newest' => 'r.submitted_at DESC, r.appointment_id DESC',
        'highest' => BOOKILI_REVIEW_SCORE . ' DESC, r.submitted_at DESC, r.appointment_id DESC',
        'lowest' => BOOKILI_REVIEW_SCORE . ', r.submitted_at DESC, r.appointment_id DESC',
        default => null,
    };
    if (!$order || $page > 10000) bookili_json_response(422, ['error' => 'Page ou tri des avis invalide.']);
    $public = $view === 'public';
    $admin = $view === 'escalated';
    $now = bookili_now();
    $fields = 'r.welcome, r.cleanliness, r.atmosphere, r.quality, r.review_text, r.salon_reply, DATE(r.submitted_at) AS day';
    $from = BOOKILI_REVIEW_FROM;
    if (!$public) {
        $fields .= ', r.appointment_id, r.revision, r.submitted_at, r.rejection_reason, r.status,
                    DATE_ADD(r.submitted_at, INTERVAL 7 DAY) AS deadline, b.service_name, b.starts_at';
        if ($admin) {
            $fields .= ', s.name AS salon_name, s.city';
            $from .= 'INNER JOIN salons s ON s.id = b.salon_id ';
        } else {
            $fields .= ', c.first_name, c.last_name, m.name AS staff_name, b.price_dzd, b.ends_at';
            $from .= 'INNER JOIN client_profiles c ON c.account_id = b.client_id
                      LEFT JOIN staff_members m ON m.id = b.staff_id AND m.salon_id = b.salon_id ';
        }
    }
    if ($admin) {
        $scope = "r.status = 'pending' AND r.submitted_at <= ? AND OCTET_LENGTH(r.review_text) > 0";
        $params = [$now->modify('-7 days')->format('Y-m-d H:i:s')];
    } else {
        $scope = 'b.salon_id = ? AND r.status = ?';
        $params = [$salonId, $public ? 'approved' : $view];
        if ($view === 'pending') {
            // An escalated backlog must not push actionable reviews off the first page.
            $order = '(r.submitted_at <= ?), ' . $order;
            $params[] = $now->modify('-7 days')->format('Y-m-d H:i:s');
        }
    }
    $statement = $pdo->prepare("SELECT $fields $from WHERE $scope ORDER BY $order LIMIT 11 OFFSET " . (($page - 1) * 10));
    $statement->execute($params);
    $rows = $statement->fetchAll();
    $entries = [];
    foreach (array_slice($rows, 0, 10) as $row) {
        $entry = bookili_review_scores($row) + ['date' => $row['day']];
        if (!$public) {
            $entry += [
                'appointmentId' => (int) $row['appointment_id'], 'version' => (int) $row['revision'],
                'submittedAt' => $row['submitted_at'], 'deadline' => $row['deadline'],
                'overdue' => $row['deadline'] <= $now->format('Y-m-d H:i:s'),
                'status' => $row['status'], 'reason' => BOOKILI_REVIEW_REASONS[$row['rejection_reason']] ?? null,
                'serviceName' => $row['service_name'], 'startsAt' => $row['starts_at'],
            ];
            $entry += $admin ? ['salonName' => $row['salon_name'], 'city' => $row['city']] : [
                'clientName' => $row['first_name'] . ' ' . $row['last_name'], 'staffName' => $row['staff_name'],
                'price' => (int) $row['price_dzd'], 'endsAt' => $row['ends_at'],
            ];
        }
        $entries[] = $entry;
    }
    $result = ['entries' => $entries, 'hasMore' => count($rows) > 10];
    if (!$public) $result['reasons'] = BOOKILI_REVIEW_REASONS;
    if (!$public && !$admin) {
        $result += bookili_review_alert($pdo, $salonId);
        $result['summary'] = bookili_review_summaries($pdo, [$salonId])[$salonId] ?? null;
    }
    return $result;
}
