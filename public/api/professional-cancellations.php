<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

bookili_require_method('GET');
try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['professional']);
    $salon = bookili_own_salon($pdo, (int) $account['id']);
    $page = bookili_id($_GET['page'] ?? 1);
    $query = $_GET['q'] ?? '';
    $by = $_GET['by'] ?? '';
    if (!is_string($query) || !preg_match('/^.{0,120}$/uD', $query) || !in_array($by, ['', 'client', 'salon'], true) || $page > 10000) {
        bookili_json_response(422, ['error' => 'Vérifiez les filtres du journal des annulations.']);
    }
    $params = [$salon['id'], ...bookili_cancellation_window()];
    $where = '';
    if (trim($query) !== '') {
        $where .= " AND LOCATE(?, CONCAT_WS(' ', c.first_name, c.last_name, p.first_name, p.last_name, b.service_name, m.name)) > 0";
        $params[] = trim($query);
    }
    if ($by !== '') {
        $where .= ' AND b.cancelled_by = ?';
        $params[] = $by;
    }
    $statement = $pdo->prepare(
        "SELECT b.id, b.starts_at, b.ends_at, b.booking_source, UNIX_TIMESTAMP(b.created_at) AS created,
                b.cancelled_at, b.cancelled_by, b.staff_id, m.name AS staff_name,
                b.service_id, b.service_name, b.price_dzd, c.first_name, c.last_name,
                sc.merged_into, main.deleted_at, a.status AS account_status, a.email,
                p.account_id, p.first_name AS primary_first, p.last_name AS primary_last, p.phone_number,
                r.starts_at AS replacement_start, r.status AS replacement_status
         FROM appointments b
         INNER JOIN client_profiles c ON c.account_id = b.client_id
         LEFT JOIN staff_members m ON m.id = b.staff_id AND m.salon_id = b.salon_id
         LEFT JOIN salon_clients sc ON sc.salon_id = b.salon_id AND sc.client_id = b.client_id
         LEFT JOIN salon_clients main ON main.salon_id = sc.salon_id AND main.client_id = COALESCE(sc.merged_into, sc.client_id)
         LEFT JOIN client_profiles p ON p.account_id = main.client_id
         LEFT JOIN accounts a ON a.id = p.account_id AND a.role = 'client'
         LEFT JOIN appointments r ON r.rebooked_from_id = b.id AND r.salon_id = b.salon_id
         WHERE b.salon_id = ? AND b.status = 'cancelled' AND b.cancelled_at BETWEEN ? AND ? $where
         ORDER BY b.cancelled_at DESC, b.id DESC LIMIT 26 OFFSET " . (($page - 1) * 25)
    );
    $statement->execute($params);
    $rows = $statement->fetchAll();
    $appointments = array_slice($rows, 0, 25);
    $services = bookili_services_by_appointment($pdo, array_column($appointments, 'id'));
    $now = bookili_now();
    foreach ($appointments as &$item) {
        $item['created_at'] = $now->setTimestamp((int) $item['created'])->format('Y-m-d H:i:s');
        $item['services'] = $services[$item['id']] ?? [];
        $item['archived'] = $item['deleted_at'] !== null;
        $item['merged'] = $item['merged_into'] !== null;
        $item['client'] = !$item['replacement_start'] && !$item['archived'] && $item['account_status'] === 'active' ? [
            'id' => (int) $item['account_id'], 'first_name' => $item['primary_first'], 'last_name' => $item['primary_last'],
            'phone_number' => $item['phone_number'], 'email' => $item['email'],
        ] : null;
        unset($item['created'], $item['merged_into'], $item['deleted_at'], $item['account_status'], $item['account_id'],
            $item['primary_first'], $item['primary_last'], $item['phone_number'], $item['email']);
    }
    unset($item);
    bookili_json_response(200, ['appointments' => $appointments, 'hasMore' => count($rows) > 25]);
} catch (Throwable $error) {
    bookili_database_error($error);
}
