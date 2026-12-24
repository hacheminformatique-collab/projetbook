<?php
declare(strict_types=1);
require_once __DIR__ . '/salon-clients.php';
require_once __DIR__ . '/waitlist-functions.php';
require_once __DIR__ . '/review-functions.php';

$method = bookili_booking_method();
$data = $method === 'POST' ? bookili_read_json() : [];

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['client', 'professional']);
    $professional = $account['role'] === 'professional';
    $now = bookili_now()->format('Y-m-d H:i:s');

    if ($method === 'GET') {
        $params = [];
        $sql = "SELECT b.id, b.salon_id, b.service_id, b.staff_id, m.name AS staff_name,
                       b.service_name, b.price_dzd, b.starts_at, b.ends_at, b.status, b.notification_version AS version,
                       s.name AS salon_name, s.city, s.address, s.phone_number AS salon_phone";
        if ($professional) $sql .= ', c.first_name, c.last_name, c.phone_number AS client_phone';
        else $sql .= ', (SELECT COUNT(*) FROM appointment_services aps WHERE aps.appointment_id = b.id) AS service_count';
        $sql .= ' FROM appointments b INNER JOIN salons s ON s.id = b.salon_id
                  LEFT JOIN staff_members m ON m.id = b.staff_id';
        if ($professional) {
            $salon = bookili_own_salon($pdo, (int) $account['id']);
            $sql .= ' INNER JOIN client_profiles c ON c.account_id = b.client_id WHERE b.salon_id = :salon_id';
            $params['salon_id'] = $salon['id'];
            if (isset($_GET['staffId'])) {
                $staffId = bookili_id($_GET['staffId']);
                $sql .= ' AND b.staff_id = :staff_id';
                $params['staff_id'] = $staffId;
            }
            $date = $_GET['date'] ?? bookili_now()->format('Y-m-d');
            $day = bookili_calendar_date($date);
            $sql .= ' AND b.starts_at >= :day_start AND b.starts_at < :day_end';
            $params += ['day_start' => $day->format('Y-m-d 00:00:00'), 'day_end' => $day->modify('+1 day')->format('Y-m-d 00:00:00')];
        } else {
            $filter = $_GET['filter'] ?? 'upcoming';
            if (!in_array($filter, ['upcoming', 'past'], true)) bookili_json_response(422, ['error' => 'Filtre invalide.']);
            $sql .= ' WHERE b.client_id = :client_id AND b.starts_at ' . ($filter === 'past' ? '<' : '>=') . ' :now';
            $params += ['client_id' => $account['id'], 'now' => $now];
        }
        $sql .= ' ORDER BY b.starts_at ' . (!$professional && $filter === 'past' ? 'DESC' : 'ASC') . ', b.id';
        $page = isset($_GET['page']) ? bookili_id($_GET['page']) : 1;
        if ($page > 10000) bookili_json_response(422, ['error' => 'Page invalide.']);
        $sql .= ' LIMIT 51 OFFSET ' . (($page - 1) * 50);
        $statement = $pdo->prepare($sql);
        $statement->execute($params);
        $rows = $statement->fetchAll();
        $appointments = array_slice($rows, 0, 50);
        foreach ($appointments as &$appointment) $appointment['version'] = (int) $appointment['version'];
        unset($appointment);
        if (!$professional && $appointments) {
            $ids = array_column($appointments, 'id');
            $services = bookili_services_by_appointment($pdo, $ids);
            $reviews = $filter === 'past' ? bookili_client_reviews($pdo, (int) $account['id'], $ids) : [];
            foreach ($appointments as &$appointment) {
                $appointment['services'] = $services[$appointment['id']] ?? [];
                $review = $reviews[$appointment['id']] ?? null;
                if ($review) $appointment['review'] = ['status' => $review['status'], 'canEdit' => $review['canEdit']];
            }
            unset($appointment);
        }
        bookili_json_response(200, ['appointments' => $appointments, 'hasMore' => count($rows) > 50]);
    }

    $action = $data['action'] ?? '';
    if (!in_array($action, ['book', 'reschedule', 'cancel', 'no_show', 'undo_no_show'], true)) {
        bookili_json_response(422, ['error' => 'Action non autorisée.']);
    }
    $attendance = in_array($action, ['no_show', 'undo_no_show'], true);
    if ($attendance && !$professional) bookili_json_response(403, ['error' => 'Cette action est réservée au professionnel du salon.']);
    $newClient = null;
    $existingClientId = null;
    $rebookFrom = null;
    if (isset($data['rebookFrom'])) {
        if (!$professional) bookili_json_response(403, ['error' => 'Le journal des annulations est réservé au salon.']);
        if ($action !== 'book' || isset($data['newClient'])) {
            bookili_json_response(422, ['error' => 'La reprise nécessite un nouveau rendez-vous avec la fiche existante.']);
        }
        $rebookFrom = bookili_id($data['rebookFrom']);
    }
    $appointmentId = $action !== 'book' ? bookili_id($data['appointmentId'] ?? null) : null;
    if ($action !== 'book' && (!is_int($data['expectedVersion'] ?? null)
        || $data['expectedVersion'] < 1 || $data['expectedVersion'] > 4294967295)) {
        bookili_json_response(422, ['error' => 'La version du rendez-vous est invalide. Actualisez vos rendez-vous avant de réessayer.']);
    }
    if ($action === 'book') {
        if ($professional) {
            if (isset($data['newClient'], $data['clientId'])) {
                bookili_json_response(422, ['error' => 'Sélectionnez un client existant ou saisissez un nouveau client, pas les deux.']);
            }
            $salonId = (int) bookili_own_salon($pdo, (int) $account['id'])['id'];
            if (isset($data['newClient'])) {
                $newClient = bookili_new_client_fields($data['newClient']);
            } else {
                $existingClientId = bookili_id($data['clientId'] ?? null);
            }
        } else {
            $salonId = bookili_id($data['salonId'] ?? null);
        }
    } else {
        $statement = $pdo->prepare('SELECT salon_id FROM appointments WHERE id = :id');
        $statement->execute(['id' => $appointmentId]);
        $salonId = $statement->fetchColumn();
        if ($salonId === false) bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
        $salonId = (int) $salonId;
    }
    if (in_array($action, ['book', 'reschedule'], true)) {
        $serviceIds = $data['serviceIds'] ?? [$data['serviceId'] ?? null];
        if (!is_array($serviceIds) || !array_is_list($serviceIds)) {
            bookili_json_response(422, ['error' => 'Sélection de prestations invalide.']);
        }
        $staffId = isset($data['staffId']) ? bookili_id($data['staffId']) : 0;
        $day = bookili_booking_date($data['date'] ?? null);
        $time = $data['time'] ?? null;
        if (!is_string($time) || !preg_match('/^([01][0-9]|2[0-3]):[0-5][0-9]$/D', $time)
            || !is_int($data['expectedPrice'] ?? null) || !is_int($data['expectedDuration'] ?? null)) {
            bookili_json_response(422, ['error' => 'Vérifiez l’horaire et la prestation sélectionnée.']);
        }
    }
    bookili_rate_limit($pdo, 'appointments', 120);
    $pdo->beginTransaction();
    // All booking, cancellation and schedule edits lock this salon first.
    $statement = $pdo->prepare('SELECT id FROM salons WHERE id = :id FOR UPDATE');
    $statement->execute(['id' => $salonId]);
    if (!$statement->fetch()) throw new RuntimeException('Appointment salon is missing.');
    if ($professional) {
        $ownSalon = bookili_own_salon($pdo, (int) $account['id'], true);
        if ((int) $ownSalon['id'] !== $salonId) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Établissement introuvable.']);
        }
    }

    $clientId = (int) $account['id'];
    if ($action === 'book' && $professional) {
        if ($newClient !== null) {
            $clientId = bookili_create_client($pdo, $salonId, $newClient, false);
        } else {
            $clientId = bookili_booking_client($pdo, $salonId, $existingClientId);
        }
        if ($rebookFrom !== null) {
            $statement = $pdo->prepare(
                "SELECT b.id FROM appointments b
                 INNER JOIN salon_clients sc ON sc.salon_id = b.salon_id AND sc.client_id = b.client_id
                 WHERE b.id = ? AND b.salon_id = ? AND b.status = 'cancelled' AND b.cancelled_at BETWEEN ? AND ?
                   AND sc.deleted_at IS NULL AND COALESCE(sc.merged_into, sc.client_id) = ?
                   AND NOT EXISTS (SELECT 1 FROM appointments replacement WHERE replacement.rebooked_from_id = b.id)
                 FOR UPDATE"
            );
            $statement->execute([$rebookFrom, $salonId, ...bookili_cancellation_window(), $clientId]);
            if (!$statement->fetchColumn()) {
                $pdo->rollBack();
                bookili_json_response(409, ['error' => 'Cette annulation est déjà reprise ou n’est plus disponible pour cette fiche. Actualisez le journal.']);
            }
        }
    }

    if ($action !== 'book') {
        $statement = $pdo->prepare('SELECT * FROM appointments WHERE id = :id FOR UPDATE');
        $statement->execute(['id' => $appointmentId]);
        $appointment = $statement->fetch();
        if (!$appointment) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
        }
        $owns = $professional
            ? (int) bookili_own_salon($pdo, (int) $account['id'])['id'] === $salonId
            : (int) $appointment['client_id'] === (int) $account['id'];
        if (!$owns) {
            $pdo->rollBack();
            bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
        }
        if ((int) $appointment['notification_version'] !== $data['expectedVersion']) {
            $pdo->rollBack();
            bookili_json_response(409, [
                'code' => 'appointment_changed',
                'error' => 'Ce rendez-vous a changé depuis son affichage. Actualisez vos rendez-vous avant de réessayer.',
            ]);
        }
        $expectedStatus = $action === 'undo_no_show' ? 'no_show' : 'confirmed';
        if ($appointment['status'] !== $expectedStatus || ($attendance
            ? $appointment['ends_at'] > $now
            : $appointment['starts_at'] <= $now)) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => $attendance
                ? 'Le statut de présence ne peut être modifié que pour un rendez-vous terminé et non annulé.'
                : 'Ce rendez-vous ne peut plus être modifié.']);
        }
        $statement = $pdo->prepare('SELECT id, voided_at FROM cash_sales WHERE appointment_id = :id');
        $statement->execute(['id' => $appointmentId]);
        $linkedSale = $statement->fetch();
        if ($linkedSale && ($action === 'reschedule' || $linkedSale['voided_at'] === null)) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => $attendance
                ? 'Ce rendez-vous a une vente active. Annulez d’abord cette vente dans le journal de caisse.'
                : 'Un rendez-vous déjà enregistré en caisse ne peut plus être déplacé. Pour l’annuler, annulez d’abord la vente dans le journal de caisse.']);
        }
    }
    if ($attendance) {
        $pdo->prepare('UPDATE appointments SET status = :status, no_show_at = :marked_at, notification_version = notification_version + 1 WHERE id = :id')
            ->execute(['status' => $action === 'no_show' ? 'no_show' : 'confirmed', 'marked_at' => $action === 'no_show' ? $now : null, 'id' => $appointmentId]);
        $pdo->commit();
        bookili_json_response(200, ['appointmentId' => $appointmentId, 'message' => $action === 'no_show'
            ? 'Rendez-vous marqué non présenté.' : 'Marquage de non-présentation retiré.']);
    }
    if ($action === 'cancel') {
        $pdo->prepare("UPDATE appointments SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?,
                       notification_version = notification_version + 1 WHERE id = ?")
            ->execute([bookili_now()->format('Y-m-d H:i:s'), $professional ? 'salon' : 'client', $appointmentId]);
        $pdo->prepare(
            "UPDATE notification_outbox SET status = 'cancelled'
             WHERE appointment_id = :id AND kind IN ('reminder_7d', 'reminder_1d')
             AND status IN ('queued', 'retry')"
        )->execute(['id' => $appointmentId]);
        bookili_queue_appointment_emails($pdo, $appointmentId, 'cancelled');
    } else {
        if (!$professional) bookili_public_salon($pdo, $salonId);
        $service = bookili_selected_services($pdo, $salonId, $serviceIds);
        $schedule = bookili_schedules($pdo, [$salonId], $day, $day, $appointmentId ?? 0)[$salonId];
        if ($schedule['staff'] && $staffId === 0) {
            $pdo->rollBack();
            bookili_json_response(422, ['error' => 'Choisissez un collaborateur pour ce rendez-vous.']);
        }
        if ((int) $service['price_dzd'] !== $data['expectedPrice']
            || (int) $service['duration_minutes'] !== $data['expectedDuration']) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => 'Le tarif ou la durée a changé. Rechargez la page pour consulter la prestation avant de confirmer.']);
        }
        $choices = bookili_staff_choices($schedule, [$service]);
        if (isset($schedule['staff'][$staffId]) && !isset($choices[$staffId])) {
            $pdo->rollBack();
            bookili_json_response(422, ['error' => 'Ce collaborateur ne réalise pas toutes les prestations choisies.']);
        }
        $slots = bookili_day_slots($schedule, $day, $choices, $staffId);
        if (!array_key_exists($time, $slots)) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => 'Ce créneau n’est plus disponible. Choisissez un autre horaire.']);
        }
        $starts = new DateTimeImmutable($day->format('Y-m-d') . ' ' . $time, new DateTimeZone('Africa/Algiers'));
        $ends = $starts->modify('+' . (int) $service['duration_minutes'] . ' minutes');
        $params = [
            'service_id' => $service['id'], 'service_name' => $service['name'], 'price' => $service['price_dzd'],
            'starts' => $starts->format('Y-m-d H:i:s'), 'ends' => $ends->format('Y-m-d H:i:s'),
            'staff_id' => $staffId > 0 ? $staffId : null,
        ];
        if ($action === 'book') {
            if (!$professional) {
                $pdo->prepare(
                    'INSERT INTO salon_clients (salon_id, client_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE client_id = client_id'
                )->execute([$salonId, $clientId]);
            }
            $sql = 'INSERT INTO appointments (salon_id, client_id, service_id, staff_id, service_name, price_dzd, starts_at, ends_at, booking_source, rebooked_from_id)
                    VALUES (:salon_id, :client_id, :service_id, :staff_id, :service_name, :price, :starts, :ends, :source, :rebook_from)';
            $params += ['salon_id' => $salonId, 'client_id' => $clientId, 'source' => $professional ? 'salon' : 'online', 'rebook_from' => $rebookFrom];
        } else {
            $sql = 'UPDATE appointments SET service_id = :service_id, staff_id = :staff_id, service_name = :service_name, price_dzd = :price,
                    starts_at = :starts, ends_at = :ends, notification_version = notification_version + 1 WHERE id = :id';
            $params['id'] = $appointmentId;
        }
        $pdo->prepare($sql)->execute($params);
        if ($action === 'book') $appointmentId = (int) $pdo->lastInsertId();
        else {
            $pdo->prepare(
                "UPDATE notification_outbox SET status = 'cancelled'
                 WHERE appointment_id = :id AND kind IN ('reminder_7d', 'reminder_1d')
                 AND status IN ('queued', 'retry')"
            )->execute(['id' => $appointmentId]);
        }
        bookili_save_appointment_services($pdo, $appointmentId, $service);
        $bookedClient = $action === 'book' ? $clientId : (int) $appointment['client_id'];
        $waiting = bookili_matching_waitlist($pdo, $salonId, $bookedClient, $day->format('Y-m-d'), $service['serviceIds']);
        if ($waiting) $pdo->prepare('DELETE FROM waitlist_entries WHERE id = ?')->execute([$waiting]);
        bookili_queue_appointment_emails($pdo, $appointmentId, $action === 'book' ? 'confirmation' : 'rescheduled');
    }
    $pdo->commit();
    $response = ['appointmentId' => $appointmentId, 'message' => $action === 'cancel' ? 'Rendez-vous annulé.' : 'Votre rendez-vous est confirmé.'];
    if ($action !== 'cancel') {
        $response['services'] = array_map(static fn(array $item): array => [
            'id' => (int) $item['id'], 'name' => $item['name'],
            'duration_minutes' => (int) $item['duration_minutes'], 'price_dzd' => (int) $item['price_dzd'],
        ], $service['services']);
    }
    bookili_json_response($action === 'book' ? 201 : 200, $response);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
