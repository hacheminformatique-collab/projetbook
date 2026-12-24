<?php
declare(strict_types=1);

require_once __DIR__ . '/waitlist-functions.php';
require_once __DIR__ . '/salon-clients.php';

$method = bookili_booking_method();
$data = $method === 'POST' ? bookili_read_json() : [];

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['client', 'professional']);
    $actor = (int) $account['id'];
    $professional = $account['role'] === 'professional';
    $now = bookili_now();

    if ($method === 'GET') {
        $page = bookili_id($_GET['page'] ?? 1);
        if ($page > 10000) bookili_json_response(422, ['error' => 'Page invalide.']);
        $params = [$now->format('Y-m-d')];
        $sql = BOOKILI_WAITLIST_ROWS . ' WHERE w.requested_date >= ?';
        if ($professional) {
            $salon = bookili_own_salon($pdo, $actor);
            $sql .= ' AND w.salon_id = ?';
            $params[] = $salon['id'];
            if (isset($_GET['date'])) {
                $sql .= ' AND w.requested_date = ?';
                $params[] = bookili_booking_date($_GET['date'])->format('Y-m-d');
            }
        } else {
            $sql .= ' AND w.client_id = ?';
            $params[] = $actor;
        }
        $statement = $pdo->prepare($sql . ' ORDER BY w.requested_date, w.id LIMIT 21 OFFSET ' . (($page - 1) * 20));
        $statement->execute($params);
        $rows = $statement->fetchAll();
        bookili_json_response(200, [
            'entries' => bookili_waitlist_offers($pdo, array_slice($rows, 0, 20), $professional),
            'hasMore' => count($rows) > 20,
        ] + ($professional ? ['enabled' => (bool) $salon['waitlist_enabled']] : []));
    }

    $action = $data['action'] ?? '';
    if (!in_array($action, ['settings', 'join', 'leave'], true)) {
        bookili_json_response(422, ['error' => 'Action de liste d’attente invalide.']);
    }
    if ($action === 'settings') {
        if (!$professional) bookili_json_response(403, ['error' => 'Réglage réservé au salon.']);
        if (!is_bool($data['enabled'] ?? null)) bookili_json_response(422, ['error' => 'Choix d’activation invalide.']);
    } elseif ($action === 'join') {
        $day = bookili_booking_date($data['date'] ?? null);
        $date = $day->format('Y-m-d');
        $staffId = isset($data['staffId']) ? bookili_id($data['staffId']) : 0;
        if (!is_array($data['serviceIds'] ?? null)) bookili_json_response(422, ['error' => 'Sélection de prestations invalide.']);
        if ($professional) $clientId = bookili_id($data['clientId'] ?? null);
        else $salonId = bookili_id($data['salonId'] ?? null);
    } else {
        $entryId = bookili_id($data['entryId'] ?? null);
    }

    bookili_rate_limit($pdo, 'waitlist', 120);
    $pdo->beginTransaction();
    if ($professional) {
        $salon = bookili_own_salon($pdo, $actor, true);
        $salonId = (int) $salon['id'];
    }
    if ($action === 'settings') {
        $pdo->prepare('UPDATE salons SET waitlist_enabled = ? WHERE id = ?')->execute([(int) $data['enabled'], $salonId]);
        $pdo->commit();
        bookili_json_response(200, ['message' => $data['enabled'] ? 'Liste d’attente activée.' : 'Liste d’attente en pause.']);
    }
    if ($action === 'leave') {
        $statement = $pdo->prepare('DELETE FROM waitlist_entries WHERE id = ? AND ' . ($professional ? 'salon_id' : 'client_id') . ' = ?');
        $statement->execute([$entryId, $professional ? $salonId : $actor]);
        if (!$statement->rowCount()) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Demande introuvable. Actualisez la liste.']);
        }
        $pdo->commit();
        bookili_json_response(200, ['message' => 'Demande retirée de la liste d’attente.']);
    }

    if ($professional) {
        bookili_booking_client($pdo, $salonId, $clientId);
    } else {
        $clientId = $actor;
        $salon = bookili_public_salon($pdo, $salonId, true);
    }
    if (!$salon['waitlist_enabled']) {
        $pdo->rollBack();
        bookili_json_response(409, ['error' => 'La liste d’attente est désactivée dans cet établissement.']);
    }
    $selection = bookili_selected_services($pdo, $salonId, $data['serviceIds']);
    $schedule = bookili_schedules($pdo, [$salonId], $day, $day)[$salonId];
    $choices = bookili_staff_choices($schedule, [$selection]);
    if (bookili_day_slots($schedule, $day, $choices, $staffId, true)) {
        $pdo->rollBack();
        bookili_json_response(409, ['code' => 'slot_available', 'error' => 'Un créneau est disponible. Choisissez un horaire pour réserver.']);
    }
    if (!bookili_waitlist_possible($schedule, $day, $choices, $staffId)) {
        $pdo->rollBack();
        bookili_json_response(422, ['error' => 'Aucun créneau ne peut se libérer pour cette sélection. Choisissez une autre date ou un autre collaborateur.']);
    }
    if (bookili_matching_waitlist($pdo, $salonId, $clientId, $date, $selection['serviceIds'])) {
        $pdo->rollBack();
        bookili_json_response(409, ['code' => 'already_waiting', 'error' => 'Une demande existe déjà pour ces prestations à cette date. Consultez la liste d’attente pour la retirer.']);
    }
    // A booking may have been confirmed between loading the full day and joining the list.
    $statement = $pdo->prepare(
        "SELECT a.id FROM appointments a INNER JOIN appointment_services i ON i.appointment_id = a.id
         WHERE a.salon_id = ? AND a.client_id = ? AND a.status = 'confirmed'
           AND a.starts_at >= ? AND a.starts_at < ? AND a.starts_at > ?
         GROUP BY a.id HAVING GROUP_CONCAT(i.service_id ORDER BY i.service_id) = ? LIMIT 1"
    );
    $statement->execute([$salonId, $clientId, $date, $day->modify('+1 day')->format('Y-m-d'),
        $now->format('Y-m-d H:i:s'), bookili_waitlist_service_key($selection['serviceIds'])]);
    if ($statement->fetchColumn()) {
        $pdo->rollBack();
        bookili_json_response(409, ['code' => 'already_booked', 'error' => 'Un rendez-vous est déjà confirmé pour ces prestations à cette date.']);
    }
    $created = $now->format('Y-m-d H:i:s');
    $pdo->prepare(
        'INSERT INTO waitlist_entries (salon_id, client_id, requested_date, staff_id, joined_by_salon, created_at, mail_after)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$salonId, $clientId, $date, $staffId ?: null, (int) $professional, $created, $professional ? null : $created]);
    $entryId = (int) $pdo->lastInsertId();
    $insert = $pdo->prepare('INSERT INTO waitlist_services (entry_id, position, service_id) VALUES (?, ?, ?)');
    foreach ($selection['serviceIds'] as $position => $id) $insert->execute([$entryId, $position, $id]);
    $pdo->commit();
    bookili_json_response(201, ['entryId' => $entryId, 'message' => $professional
        ? 'Client ajouté à la liste d’attente. Contactez-le dès qu’un créneau se libère.'
        : 'Demande enregistrée. Vous serez prévenu par e-mail si un créneau se libère. Aucun rendez-vous réservé.']);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
