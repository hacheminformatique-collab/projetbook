<?php
declare(strict_types=1);
require_once __DIR__ . '/salon-clients.php';

function bookili_duplicate_candidates(PDO $pdo, int $salonId, ?array $ids = null): PDOStatement
{
    $statement = $pdo->prepare(
        "SELECT c.account_id AS id, c.first_name, c.last_name, c.phone_number, c.date_of_birth, a.email,
                LOWER(TRIM(c.first_name)) AS first_key, LOWER(TRIM(c.last_name)) AS last_key,
                EXISTS (SELECT 1 FROM salon_clients child WHERE child.salon_id = sc.salon_id AND child.merged_into = sc.client_id) AS has_links
         FROM salon_clients sc
         INNER JOIN client_profiles c ON c.account_id = sc.client_id
         INNER JOIN accounts a ON a.id = sc.client_id AND a.role = 'client' AND a.status = 'active'
         WHERE sc.salon_id = ? AND sc.merged_into IS NULL AND sc.deleted_at IS NULL
           AND (sc.added_manually = 1 OR EXISTS (
                SELECT 1 FROM appointments b WHERE b.salon_id = sc.salon_id AND b.client_id = sc.client_id AND b.status = 'confirmed'
           ) OR EXISTS (SELECT 1 FROM salon_clients child WHERE child.salon_id = sc.salon_id AND child.merged_into = sc.client_id))"
         . ($ids ? ' AND sc.client_id IN (?, ?) FOR UPDATE' : ' ORDER BY sc.client_id')
    );
    $statement->execute([$salonId, ...($ids ?? [])]);
    return $statement;
}

function bookili_duplicate_keys(array $row): array
{
    $identity = preg_replace('/\s+/u', ' ', $row['first_key'] . "\0" . $row['last_key']);
    $keys = ["identity:$identity\0" . $row['date_of_birth'] => 'Même nom, prénom et date de naissance'];
    $phone = preg_replace('/[^\d+]/', '', $row['phone_number']);
    $phone = preg_replace('/^(?:\+213|00213)0?(\d{8,9})$/D', '0$1', $phone);
    if (preg_match('/^\+?\d{8,15}$/D', $phone)) $keys['phone:' . $phone] = 'Même téléphone';
    return $keys;
}

function bookili_duplicate_pairs(PDO $pdo, int $salonId, int $page): array
{
    $seen = [];
    $pairs = [];
    $skip = ($page - 1) * 25;
    foreach (bookili_duplicate_candidates($pdo, $salonId) as $row) {
        $keys = bookili_duplicate_keys($row);
        unset($row['first_key'], $row['last_key']);
        $row['id'] = (int) $row['id'];
        $matches = [];
        foreach ($keys as $key => $reason) {
            // Compare only within a matching group, including families sharing one phone.
            foreach ($seen[$key] ?? [] as $first) {
                if (isset($matches[$first['id']])) continue;
                $matches[$first['id']] = true;
                if ($skip-- > 0) continue;
                if (count($pairs) === 25) return ['pairs' => $pairs, 'hasMore' => true];
                $pairs[] = ['first' => $first, 'second' => $row, 'reason' => $reason];
            }
            $seen[$key][] = $row;
        }
    }
    return ['pairs' => $pairs, 'hasMore' => false];
}

function bookili_change_merge(PDO $pdo, int $salonId, int $primary, int $source, bool $merge): void
{
    if ($merge) {
        $rows = [];
        foreach (bookili_duplicate_candidates($pdo, $salonId, [$primary, $source]) as $row) $rows[$row['id']] = $row;
        if (!isset($rows[$primary], $rows[$source])) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Fiche introuvable ou déjà fusionnée. Actualisez les doublons.']);
        }
        if ($rows[$source]['has_links'] || !array_intersect_key(bookili_duplicate_keys($rows[$primary]), bookili_duplicate_keys($rows[$source]))) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => 'Ces fiches ne correspondent plus ou la fiche à rattacher regroupe déjà des clients. Vérifiez les doublons.']);
        }
        $pdo->prepare('UPDATE salon_clients SET merged_into = ? WHERE salon_id = ? AND client_id = ?')
            ->execute([$primary, $salonId, $source]);
    } else {
        $statement = $pdo->prepare('UPDATE salon_clients SET merged_into = NULL WHERE salon_id = ? AND client_id = ? AND merged_into = ?');
        $statement->execute([$salonId, $source, $primary]);
        if ($statement->rowCount() !== 1) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Cette fusion est introuvable dans votre établissement.']);
        }
    }
}

function bookili_professional_client_detail(PDO $pdo, int $salonId, int $clientId, int $historyPage): never
{
    $statement = $pdo->prepare(
        'SELECT c.account_id AS id, c.first_name, c.last_name, c.phone_number, c.date_of_birth, a.email, main.deleted_at,
                main.client_type AS clientType, main.wilaya_code AS wilaya
         FROM salon_clients sc
         INNER JOIN salon_clients main ON main.salon_id = sc.salon_id AND main.client_id = COALESCE(sc.merged_into, sc.client_id)
         INNER JOIN client_profiles c ON c.account_id = main.client_id
         INNER JOIN accounts a ON a.id = c.account_id AND a.role = \'client\'
         WHERE sc.client_id = :client AND sc.salon_id = :salon'
    );
    $statement->execute(['client' => $clientId, 'salon' => $salonId]);
    $client = $statement->fetch();
    if (!$client) bookili_json_response(404, ['error' => 'Client introuvable dans votre établissement.']);
    if ($client['deleted_at'] !== null) {
        bookili_json_response(410, [
            'code' => 'client_archived',
            'error' => 'Fiche supprimée de votre fichier clients. Restaurez-la dans Clients → Fiches supprimées pour consulter son historique.',
        ]);
    }
    $clientId = (int) $client['id'];
    $statement = $pdo->prepare(
        "SELECT sc.client_id AS id, c.first_name, c.last_name, c.phone_number, a.email, n.note AS private_note,
                sc.client_type AS clientType, sc.wilaya_code AS wilaya
         FROM salon_clients sc INNER JOIN client_profiles c ON c.account_id = sc.client_id
         INNER JOIN accounts a ON a.id = sc.client_id
         LEFT JOIN professional_client_notes n ON n.salon_id = sc.salon_id AND n.client_id = sc.client_id
         WHERE sc.salon_id = ? AND sc.merged_into = ? ORDER BY sc.client_id"
    );
    $statement->execute([$salonId, $clientId]);
    $linked = $statement->fetchAll();
    $ids = implode(',', [$clientId, ...array_map('intval', array_column($linked, 'id'))]);
    $fields = bookili_client_fields($pdo, $salonId);
    $values = [];
    if ($fields) {
        $statement = $pdo->prepare(
            "SELECT v.client_id, v.field_id, v.field_value FROM salon_client_values v
             INNER JOIN salon_client_fields f ON f.salon_id = v.salon_id AND f.id = v.field_id AND f.is_active = 1
             WHERE v.salon_id = ? AND v.client_id IN ($ids)"
        );
        $statement->execute([$salonId]);
        foreach ($statement as $value) $values[$value['client_id']][$value['field_id']] = $value['field_value'];
    }
    $client['customFields'] = (object) ($values[$clientId] ?? []);
    foreach ($linked as &$source) $source['customFields'] = (object) ($values[$source['id']] ?? []);
    unset($source);

    $now = bookili_now()->format('Y-m-d H:i:s');
    $statement = $pdo->prepare(
        "SELECT COUNT(*) AS appointment_count,
                COALESCE(SUM(status = 'confirmed'), 0) AS confirmed_count,
                COALESCE(SUM(status = 'no_show'), 0) AS no_show_count,
                COALESCE(SUM(status = 'cancelled'), 0) AS cancelled_count,
                MAX(CASE WHEN status = 'confirmed' AND ends_at <= :last_now THEN starts_at END) AS latest_visit,
                MIN(CASE WHEN status = 'confirmed' AND starts_at > :next_now THEN starts_at END) AS next_appointment
         FROM appointments WHERE salon_id = :salon AND client_id IN ($ids)"
    );
    $statement->execute([
        'last_now' => $now, 'next_now' => $now, 'salon' => $salonId,
    ]);
    $stats = $statement->fetch();

    $statement = $pdo->prepare(
        "SELECT COALESCE(SUM(cs.total_dzd), 0) AS total_spent_dzd,
                COALESCE(SUM(cs.collected_dzd), 0) AS total_collected_dzd,
                COALESCE(SUM(cs.gift_card_applied_dzd), 0) AS total_gift_card_dzd,
                COUNT(DISTINCT CASE WHEN b.status = 'confirmed' AND b.ends_at <= :visit_now THEN DATE(b.starts_at) END) AS paid_visit_days,
                MIN(CASE WHEN b.status = 'confirmed' AND b.ends_at <= :first_now THEN b.starts_at END) AS first_paid_visit,
                MAX(CASE WHEN b.status = 'confirmed' AND b.ends_at <= :last_now THEN b.starts_at END) AS last_paid_visit
         FROM appointments b
         INNER JOIN cash_sales cs ON cs.appointment_id = b.id AND cs.voided_at IS NULL
         WHERE b.salon_id = :salon AND b.client_id IN ($ids) AND cs.salon_id = b.salon_id"
    );
    $statement->execute(['salon' => $salonId, 'visit_now' => $now, 'first_now' => $now, 'last_now' => $now]);
    $activity = $statement->fetch();
    foreach (['total_spent_dzd', 'total_collected_dzd', 'total_gift_card_dzd', 'paid_visit_days'] as $field) {
        $client[$field] = (int) $activity[$field];
    }
    $client['last_paid_visit'] = $activity['last_paid_visit'];
    $client['average_visit_interval_days'] = null;
    if ($client['paid_visit_days'] > 1) {
        $first = bookili_calendar_date(substr($activity['first_paid_visit'], 0, 10));
        $last = bookili_calendar_date(substr($activity['last_paid_visit'], 0, 10));
        $client['average_visit_interval_days'] = round($first->diff($last)->days / ($client['paid_visit_days'] - 1), 1);
    }

    $statement = $pdo->prepare(
        'SELECT note, updated_at FROM professional_client_notes WHERE salon_id = :salon AND client_id = :client'
    );
    $statement->execute(['salon' => $salonId, 'client' => $clientId]);
    $note = $statement->fetch();
    $client['private_note'] = $note['note'] ?? '';
    $client['private_note_updated_at'] = $note['updated_at'] ?? null;
    $client['id'] = (int) $client['id'];
    foreach (['appointment_count', 'confirmed_count', 'cancelled_count', 'no_show_count'] as $field) $stats[$field] = (int) $stats[$field];
    $client += $stats;

    $statement = $pdo->prepare(
        'SELECT b.id, b.client_id, b.starts_at, b.ends_at, b.service_name, b.price_dzd, b.status,
                COALESCE(n.note, \'\') AS private_note, cs.total_dzd AS sale_total_dzd,
                cs.payment_method, cs.voided_at
         FROM appointments b
         LEFT JOIN appointment_private_notes n ON n.appointment_id = b.id
         LEFT JOIN cash_sales cs ON cs.appointment_id = b.id AND cs.salon_id = b.salon_id
         WHERE b.salon_id = :salon AND b.client_id IN (' . $ids . ')
         ORDER BY b.starts_at DESC, b.id DESC LIMIT 51 OFFSET ' . (($historyPage - 1) * 50)
    );
    $statement->execute(['salon' => $salonId]);
    $appointments = $statement->fetchAll();
    foreach ($appointments as &$appointment) {
        $appointment['id'] = (int) $appointment['id'];
        $appointment['price_dzd'] = (int) $appointment['price_dzd'];
        if ($appointment['sale_total_dzd'] !== null) $appointment['sale_total_dzd'] = (int) $appointment['sale_total_dzd'];
    }
    unset($appointment);
    bookili_json_response(200, [
        'client' => $client,
        'linkedClients' => $linked,
        'fields' => $fields,
        'appointments' => array_slice($appointments, 0, 50),
        'historyPage' => $historyPage,
        'hasMoreHistory' => count($appointments) > 50,
    ]);
}

$method = bookili_booking_method();
$data = $method === 'POST' ? bookili_read_json() : [];

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['professional']);
    $salon = bookili_own_salon($pdo, (int) $account['id']);
    $salonId = (int) $salon['id'];

    if ($method === 'POST') {
        $action = $data['action'] ?? '';
        if ($action === 'create') {
            $client = bookili_new_client_fields($data['newClient'] ?? null);
            bookili_rate_limit($pdo, 'salon-client-create', 60);
            $pdo->beginTransaction();
            bookili_own_salon($pdo, (int) $account['id'], true);
            $id = bookili_create_client($pdo, $salonId, $client, true);
            $pdo->commit();
            bookili_json_response(201, ['clientId' => $id, 'message' => 'Fiche créée sans rendez-vous.']);
        }
        if (in_array($action, ['merge', 'unmerge'], true)) {
            $primary = bookili_id($data['clientId'] ?? null);
            $source = bookili_id($data['sourceId'] ?? null);
            if ($primary === $source) bookili_json_response(422, ['error' => 'Sélectionnez deux fiches différentes.']);
            $merge = $action === 'merge';
            bookili_rate_limit($pdo, 'salon-client-merge', 120);
            $pdo->beginTransaction();
            bookili_own_salon($pdo, (int) $account['id'], true);
            bookili_change_merge($pdo, $salonId, $primary, $source, $merge);
            $pdo->commit();
            bookili_json_response(200, ['message' => $merge ? 'Fiches fusionnées pour votre établissement.' : 'Les deux fiches sont de nouveau séparées.']);
        }
        if (!in_array($action, ['save_note', 'save_fields', 'delete', 'restore'], true)) {
            bookili_json_response(422, ['error' => 'Action de fiche client invalide.']);
        }
        $clientId = bookili_id($data['clientId'] ?? null);
        $note = $data['note'] ?? null;
        if ($action === 'save_note' && (!is_string($note) || strlen($note) > 4000 || str_contains($note, "\0"))) {
            bookili_json_response(422, ['error' => 'La note client doit contenir au maximum 4 000 octets.']);
        }
        $statistics = $action === 'save_fields' && (array_key_exists('clientType', $data) || array_key_exists('wilaya', $data))
            ? bookili_client_statistics_fields($data) : null;
        bookili_rate_limit($pdo, $action === 'save_note' ? 'professional-client-notes' : 'salon-client-' . $action, 120);
        $pdo->beginTransaction();
        bookili_own_salon($pdo, (int) $account['id'], true);
        $statement = $pdo->prepare(
            'SELECT deleted_at FROM salon_clients WHERE salon_id = :salon AND client_id = :client AND merged_into IS NULL FOR UPDATE'
        );
        $statement->execute(['salon' => $salonId, 'client' => $clientId]);
        $member = $statement->fetch();
        if (!$member || ($member['deleted_at'] !== null) !== ($action === 'restore')) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Client introuvable dans votre établissement.']);
        }
        $updatedAt = bookili_now()->format('Y-m-d H:i:s');
        if ($action === 'delete') {
            $statement = $pdo->prepare('SELECT 1 FROM salon_clients WHERE salon_id = ? AND merged_into = ? LIMIT 1');
            $statement->execute([$salonId, $clientId]);
            if ($statement->fetchColumn()) {
                $pdo->rollBack();
                bookili_json_response(409, ['error' => 'Séparez d’abord les fiches rattachées à ce client.']);
            }
            $pdo->prepare('UPDATE salon_clients SET deleted_at = ? WHERE salon_id = ? AND client_id = ?')
                ->execute([$updatedAt, $salonId, $clientId]);
            $pdo->commit();
            bookili_json_response(200, ['message' => 'Fiche déplacée dans les fiches supprimées. Les rendez-vous sont conservés.']);
        }
        if ($action === 'restore') {
            // Explicitly add the client back even if the last confirmed booking was cancelled meanwhile.
            $pdo->prepare('UPDATE salon_clients SET deleted_at = NULL, added_manually = 1 WHERE salon_id = ? AND client_id = ?')
                ->execute([$salonId, $clientId]);
            $pdo->commit();
            bookili_json_response(200, ['message' => 'Fiche restaurée dans votre fichier clients.']);
        }
        if ($action === 'save_fields') {
            bookili_save_client_values($pdo, $salonId, $clientId, $data['customFields'] ?? null);
            if ($statistics !== null) {
                $pdo->prepare('UPDATE salon_clients SET client_type = ?, wilaya_code = ? WHERE salon_id = ? AND client_id = ?')
                    ->execute([$statistics['clientType'], $statistics['wilaya'], $salonId, $clientId]);
            }
            $pdo->commit();
            bookili_json_response(200, ['message' => 'Champs privés enregistrés.']);
        }
        $pdo->prepare(
            'INSERT INTO professional_client_notes (salon_id, client_id, note, updated_at)
             VALUES (:salon, :client, :note, :updated)
             ON DUPLICATE KEY UPDATE note = VALUES(note), updated_at = VALUES(updated_at)'
        )->execute([
            'salon' => $salonId, 'client' => $clientId, 'note' => trim($note), 'updated' => $updatedAt,
        ]);
        $pdo->commit();
        bookili_json_response(200, ['message' => 'Note privée de la fiche client enregistrée.', 'updatedAt' => $updatedAt]);
    }

    if (isset($_GET['clientId'])) {
        $clientId = bookili_id($_GET['clientId']);
        $historyPage = isset($_GET['historyPage']) ? bookili_id($_GET['historyPage']) : 1;
        if ($historyPage > 10000) bookili_json_response(422, ['error' => 'Page d’historique invalide.']);
        bookili_professional_client_detail($pdo, $salonId, $clientId, $historyPage);
    }

    $page = isset($_GET['page']) ? bookili_id($_GET['page']) : 1;
    $queryInput = $_GET['q'] ?? '';
    if (!is_string($queryInput)) bookili_json_response(422, ['error' => 'Recherche invalide.']);
    $query = trim($queryInput);
    if (strlen($query) > 120 || ($query !== '' && strlen($query) < 2) || $page > 10000) {
        bookili_json_response(422, ['error' => 'Recherche invalide ou trop courte. Saisissez au moins 2 caractères.']);
    }
    $view = $_GET['view'] ?? 'directory';
    if ($view === 'duplicates') {
        bookili_json_response(200, bookili_duplicate_pairs($pdo, $salonId, $page));
    }
    if (!in_array($view, ['directory', 'deleted'], true)) {
        bookili_json_response(422, ['error' => 'Vue du fichier clients invalide.']);
    }
    bookili_json_response(200, bookili_salon_client_list($pdo, $salonId, $query, $page, $view));
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
