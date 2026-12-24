<?php
declare(strict_types=1);
require_once __DIR__ . '/salon-clients.php';

$method = bookili_booking_method();
$data = $method === 'POST' ? bookili_read_json() : [];

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['professional']);
    $salon = bookili_own_salon($pdo, (int) $account['id']);
    if (isset($_GET['clients'])) {
        $query = trim(is_string($_GET['clients']) ? $_GET['clients'] : '');
        if (strlen($query) < 2 || strlen($query) > 100) {
            bookili_json_response(422, ['error' => 'Saisissez au moins 2 caractères pour rechercher un client.']);
        }
        bookili_rate_limit($pdo, 'professional-client-search', 120);
        bookili_json_response(200, bookili_salon_client_list($pdo, (int) $salon['id'], $query, 1, 'agenda'));
    }
    if ($method === 'POST') {
        $appointmentId = bookili_id($data['appointmentId'] ?? null);
        $note = $data['note'] ?? null;
        if (!is_string($note) || strlen($note) > 4000 || str_contains($note, "\0")) {
            bookili_json_response(422, ['error' => 'La note doit contenir au maximum 4 000 octets.']);
        }
        bookili_rate_limit($pdo, 'appointment-notes', 120);
        $pdo->beginTransaction();
        bookili_own_salon($pdo, (int) $account['id'], true);
        $statement = $pdo->prepare('SELECT id FROM appointments WHERE id = :id AND salon_id = :salon FOR UPDATE');
        $statement->execute(['id' => $appointmentId, 'salon' => $salon['id']]);
        if (!$statement->fetchColumn()) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
        }
        $pdo->prepare(
            'INSERT INTO appointment_private_notes (appointment_id, note, updated_at) VALUES (:id, :note, :updated)
             ON DUPLICATE KEY UPDATE note = VALUES(note), updated_at = VALUES(updated_at)'
        )->execute(['id' => $appointmentId, 'note' => trim($note), 'updated' => bookili_now()->format('Y-m-d H:i:s')]);
        $pdo->commit();
        bookili_json_response(200, ['message' => 'Note privée enregistrée.']);
    }

    if (isset($_GET['historyFor'])) {
        $appointmentId = bookili_id($_GET['historyFor']);
        $statement = $pdo->prepare('SELECT client_id FROM appointments WHERE id = :id AND salon_id = :salon');
        $statement->execute(['id' => $appointmentId, 'salon' => $salon['id']]);
        $clientId = $statement->fetchColumn();
        if ($clientId === false) bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
        $statement = $pdo->prepare(
            "SELECT b.id, b.starts_at, b.service_name, n.note
             FROM appointments b INNER JOIN appointment_private_notes n ON n.appointment_id = b.id
             INNER JOIN salon_clients sc ON sc.salon_id = b.salon_id AND sc.client_id = b.client_id
             INNER JOIN salon_clients current_client ON current_client.salon_id = sc.salon_id AND current_client.client_id = :client
             WHERE b.salon_id = :salon AND COALESCE(sc.merged_into, sc.client_id) = COALESCE(current_client.merged_into, current_client.client_id) AND b.id <> :id
               AND sc.deleted_at IS NULL AND b.status = 'confirmed' AND b.ends_at <= :now AND n.note <> ''
             ORDER BY b.starts_at DESC, b.id DESC LIMIT 10"
        );
        $statement->execute([
            'salon' => $salon['id'], 'client' => $clientId, 'id' => $appointmentId,
            'now' => bookili_now()->format('Y-m-d H:i:s'),
        ]);
        bookili_json_response(200, ['history' => $statement->fetchAll()]);
    }

    $day = bookili_calendar_date($_GET['date'] ?? bookili_now()->format('Y-m-d'));
    $statement = $pdo->prepare(
        'SELECT b.id, b.client_id, b.service_id, b.staff_id, b.service_name, b.price_dzd, b.status, b.notification_version AS version, cs.id AS cash_sale_id, cs.voided_at,
                b.starts_at, b.ends_at, c.first_name, c.last_name, c.phone_number, c.date_of_birth,
                a.email, COALESCE(n.note, \'\') AS private_note, s.agenda_color AS service_color
         FROM appointments b
         LEFT JOIN services s ON s.id = b.service_id AND s.salon_id = b.salon_id
         INNER JOIN client_profiles c ON c.account_id = b.client_id
         INNER JOIN accounts a ON a.id = b.client_id
         LEFT JOIN appointment_private_notes n ON n.appointment_id = b.id
         LEFT JOIN cash_sales cs ON cs.appointment_id = b.id
         WHERE b.salon_id = :salon AND b.status IN (\'confirmed\', \'no_show\')
           AND b.starts_at < :day_end AND b.ends_at > :day_start
         ORDER BY b.starts_at, b.id LIMIT 1001'
    );
    $statement->execute([
        'salon' => $salon['id'], 'day_start' => $day->format('Y-m-d 00:00:00'),
        'day_end' => $day->modify('+1 day')->format('Y-m-d 00:00:00'),
    ]);
    $appointments = $statement->fetchAll();
    if (count($appointments) > 1000) bookili_json_response(422, ['error' => 'Trop de rendez-vous à afficher pour cette journée.']);
    if ($appointments) {
        $ids = array_column($appointments, 'id');
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $serviceStatement = $pdo->prepare(
            "SELECT appointment_id, service_id, service_name, duration_minutes, price_dzd
             FROM appointment_services WHERE appointment_id IN ($placeholders) ORDER BY appointment_id, position"
        );
        $serviceStatement->execute($ids);
        $serviceRows = [];
        foreach ($serviceStatement->fetchAll() as $row) {
            $serviceRows[$row['appointment_id']][] = [
                'id' => (int) $row['service_id'], 'name' => $row['service_name'],
                'duration_minutes' => (int) $row['duration_minutes'], 'price_dzd' => (int) $row['price_dzd'],
            ];
        }
        foreach ($appointments as &$appointment) {
            $appointment['services'] = $serviceRows[$appointment['id']] ?? [];
            $appointment['id'] = (int) $appointment['id'];
            $appointment['service_id'] = (int) $appointment['service_id'];
            $appointment['version'] = (int) $appointment['version'];
        }
        unset($appointment);
    }
    $statement = $pdo->prepare(
        'SELECT m.id, m.name, m.is_active, m.agenda_color, h.opens_at, h.closes_at, h.pause_starts_at, h.pause_ends_at
         FROM staff_members m LEFT JOIN staff_hours h ON h.staff_id = m.id AND h.weekday = :weekday
         WHERE m.salon_id = :salon ORDER BY ' . BOOKILI_STAFF_ORDER
    );
    $statement->execute(['salon' => $salon['id'], 'weekday' => (int) $day->format('N')]);
    $staff = $statement->fetchAll();
    $skills = bookili_staff_services($pdo, [$salon['id']]);
    foreach ($staff as &$member) $member['serviceIds'] = $skills[$member['id']] ?? null;
    unset($member);
    $statement = $pdo->prepare(
        'SELECT a.staff_id, a.reason FROM staff_absences a
         INNER JOIN staff_members m ON m.id = a.staff_id
         WHERE m.salon_id = :salon AND a.start_date <= :absence_end_day AND a.end_date >= :absence_start_day'
    );
    $statement->execute([
        'salon' => $salon['id'], 'absence_end_day' => $day->format('Y-m-d'),
        'absence_start_day' => $day->format('Y-m-d'),
    ]);
    $staffAbsences = $statement->fetchAll();
    foreach ($staffAbsences as &$absence) $absence['staff_id'] = (int) $absence['staff_id'];
    unset($absence);
    $statement = $pdo->prepare('SELECT opens_at, closes_at, pause_starts_at, pause_ends_at FROM salon_hours WHERE salon_id = :salon AND weekday = :weekday');
    $statement->execute(['salon' => $salon['id'], 'weekday' => (int) $day->format('N')]);
    $hours = $statement->fetch();
    $statement = $pdo->prepare('SELECT 1 FROM salon_closures WHERE salon_id = :salon AND closure_date = :day');
    $statement->execute(['salon' => $salon['id'], 'day' => $day->format('Y-m-d')]);
    $closed = (bool) $statement->fetchColumn();
    $statement = $pdo->prepare('SELECT id, name, duration_minutes, price_dzd, agenda_color FROM services WHERE salon_id = :salon AND is_active = 1 ORDER BY ' . BOOKILI_SERVICE_ORDER);
    $statement->execute(['salon' => $salon['id']]);
    $services = $statement->fetchAll();
    $statement = $pdo->prepare(
        'SELECT agenda_show_time, agenda_show_client, agenda_show_services,
                agenda_show_note, agenda_show_add_button FROM salons WHERE id = :id'
    );
    $statement->execute(['id' => $salon['id']]);
    $displaySettings = $statement->fetch();
    $waiting = 0;
    if ($salon['waitlist_enabled'] && $day >= bookili_now()->setTime(0, 0)) {
        $statement = $pdo->prepare(
            "SELECT COUNT(*) FROM waitlist_entries w INNER JOIN accounts a ON a.id = w.client_id
             WHERE w.salon_id = ? AND w.requested_date = ? AND a.status = 'active'"
        );
        $statement->execute([$salon['id'], $day->format('Y-m-d')]);
        $waiting = (int) $statement->fetchColumn();
    }
    bookili_json_response(200, [
        'salonId' => (int) $salon['id'], 'date' => $day->format('Y-m-d'),
        'waitlistCount' => $waiting,
        'hours' => $hours ?: null, 'closed' => $closed, 'staff' => $staff,
        'staffAbsences' => $staffAbsences, 'appointments' => $appointments, 'services' => $services,
        'displaySettings' => [
            'showTime' => (bool) $displaySettings['agenda_show_time'],
            'showClient' => (bool) $displaySettings['agenda_show_client'],
            'showServices' => (bool) $displaySettings['agenda_show_services'],
            'showNote' => (bool) $displaySettings['agenda_show_note'],
            'showAddButton' => (bool) $displaySettings['agenda_show_add_button'],
        ],
    ]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
