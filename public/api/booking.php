<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

const BOOKILI_SERVICE_CATEGORIES = ['coiffeur', 'barbier', 'manucure', 'institut', 'bien-etre', 'maquillage', 'spa', 'massage'];
const BOOKILI_STAFF_ORDER = 'm.display_order IS NULL, m.display_order, m.is_active DESC, m.name, m.id';
const BOOKILI_SERVICE_ORDER = 'display_order IS NULL, display_order, is_active DESC, name, id';
const BOOKILI_SERVICE_SETTINGS_ORDER = 'display_order IS NULL, display_order, id';
const BOOKILI_AGENDA_FIELDS = ['showTime', 'showClient', 'showServices', 'showNote'];

function bookili_now(): DateTimeImmutable
{
    return new DateTimeImmutable('now', new DateTimeZone('Africa/Algiers'));
}

function bookili_id(mixed $value): int
{
    if ((!is_string($value) && !is_int($value))
        || !preg_match('/^[1-9][0-9]*$/D', (string) $value)
        || filter_var($value, FILTER_VALIDATE_INT) === false) {
        bookili_json_response(422, ['error' => 'Identifiant invalide.']);
    }
    return (int) $value;
}

function bookili_booking_method(): string
{
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if (!in_array($method, ['GET', 'POST'], true)) {
        header('Allow: GET, POST');
        bookili_json_response(405, ['error' => 'Méthode non autorisée.']);
    }
    if ($method === 'POST') {
        bookili_require_csrf();
    }
    return $method;
}

function bookili_own_salon(PDO $pdo, int $accountId, bool $lock = false): array
{
    $statement = $pdo->prepare(
        'SELECT s.* FROM salons s
         INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
         WHERE p.account_id = :account_id ORDER BY s.id LIMIT 1' . ($lock ? ' FOR UPDATE' : '')
    );
    $statement->execute(['account_id' => $accountId]);
    $salon = $statement->fetch();
    if (!$salon) {
        throw new RuntimeException('Approved professional salon is missing.');
    }
    return $salon;
}

function bookili_valid_agenda_order(mixed $order): bool
{
    if (!is_array($order) || !array_is_list($order) || count($order) !== count(BOOKILI_AGENDA_FIELDS)) return false;
    foreach (BOOKILI_AGENDA_FIELDS as $field) {
        if (!in_array($field, $order, true)) return false;
    }
    return true;
}

function bookili_agenda_settings(array $salon): array
{
    $order = explode(',', $salon['agenda_field_order']);
    if (!bookili_valid_agenda_order($order)) throw new RuntimeException('Invalid stored agenda field order.');
    return [
        'showTime' => (bool) $salon['agenda_show_time'],
        'showClient' => (bool) $salon['agenda_show_client'],
        'showServices' => (bool) $salon['agenda_show_services'],
        'showNote' => (bool) $salon['agenda_show_note'],
        'showAddButton' => (bool) $salon['agenda_show_add_button'],
        'showColors' => (bool) $salon['agenda_show_colors'],
        'fieldOrder' => $order,
    ];
}

function bookili_agenda_color(mixed $value): ?string
{
    if ($value === null) return null;
    if (!is_string($value) || !preg_match('/^#[0-9a-f]{6}$/iD', $value)) {
        bookili_json_response(422, ['error' => 'Choisissez une couleur valide pour l’agenda.']);
    }
    return strtolower($value);
}

function bookili_reorder_catalog(PDO $pdo, int $accountId, bool $staff, array $data): int
{
    $ids = $data['ids'] ?? null;
    $previous = $data['previousIds'] ?? null;
    if (!is_array($ids) || !array_is_list($ids) || !$ids || !is_array($previous) || !array_is_list($previous)) {
        bookili_json_response(422, ['error' => 'Ordre de la liste invalide.']);
    }
    $ids = array_map('bookili_id', $ids);
    $previous = array_map('bookili_id', $previous);
    $pdo->beginTransaction();
    $salonId = (int) bookili_own_salon($pdo, $accountId, true)['id'];
    $statement = $pdo->prepare($staff
        ? 'SELECT m.id FROM staff_members m WHERE m.salon_id = ? ORDER BY ' . BOOKILI_STAFF_ORDER
        : 'SELECT id FROM services WHERE salon_id = ? ORDER BY ' . BOOKILI_SERVICE_SETTINGS_ORDER);
    $statement->execute([$salonId]);
    $existing = array_map('intval', $statement->fetchAll(PDO::FETCH_COLUMN));
    if ($previous !== $existing) {
        $pdo->rollBack();
        bookili_json_response(409, ['error' => 'La liste a changé. Actualisez-la avant de modifier son ordre.']);
    }
    if (count($ids) !== count($existing) || array_diff($existing, $ids)) {
        $pdo->rollBack();
        bookili_json_response(422, ['error' => 'Chaque élément de votre établissement doit apparaître une seule fois.']);
    }
    $statement = $pdo->prepare($staff
        ? 'UPDATE staff_members SET display_order = ? WHERE salon_id = ? AND id = ?'
        : 'UPDATE services SET display_order = ? WHERE salon_id = ? AND id = ?');
    foreach ($ids as $index => $id) $statement->execute([$index + 1, $salonId, $id]);
    $pdo->commit();
    return $salonId;
}

function bookili_public_salon(PDO $pdo, int $salonId, bool $lock = false): array
{
    $statement = $pdo->prepare(
        "SELECT s.id, s.name, s.wilaya_code, s.city, s.address, s.phone_number, s.is_public,
                s.booking_message, s.public_description, s.waitlist_enabled
         FROM salons s
         INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
         INNER JOIN accounts a ON a.id = p.account_id
         WHERE s.id = :id AND s.is_public = 1 AND a.status = 'active' AND a.role = 'professional'"
        . ($lock ? ' FOR UPDATE' : '')
    );
    $statement->execute(['id' => $salonId]);
    $salon = $statement->fetch();
    if (!$salon) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        bookili_json_response(404, ['error' => 'Cet établissement n’est pas disponible à la réservation.']);
    }
    return $salon;
}

function bookili_calendar_date(mixed $value): DateTimeImmutable
{
    $date = is_string($value) && preg_match('/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/D', $value)
        ? DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('Africa/Algiers'))
        : false;
    if (!$date || $date->format('Y-m-d') !== $value) {
        bookili_json_response(422, ['error' => 'Date invalide.']);
    }
    return $date;
}

function bookili_booking_date(mixed $value): DateTimeImmutable
{
    $date = bookili_calendar_date($value);
    $today = bookili_now()->setTime(0, 0);
    if ($date < $today || $date > $today->modify('+60 days')) {
        bookili_json_response(422, ['error' => 'Choisissez une date entre aujourd’hui et les 60 prochains jours.']);
    }
    return $date;
}

function bookili_report_period(): array
{
    $today = bookili_now()->format('Y-m-d');
    $from = bookili_calendar_date($_GET['from'] ?? $today);
    $to = bookili_calendar_date($_GET['to'] ?? $today);
    $page = isset($_GET['page']) ? bookili_id($_GET['page']) : 1;
    if ($from < bookili_calendar_date('2000-01-01') || $to < $from || $to->format('Y-m-d') > $today
        || $from->diff($to)->days > 365 || $page > 10000) {
        bookili_json_response(422, ['error' => 'Sélectionnez une période passée ou en cours de 366 jours maximum.']);
    }
    return [$from, $to, $page];
}

function bookili_cancellation_window(): array
{
    $now = bookili_now();
    return [$now->modify('-30 days')->format('Y-m-d H:i:s'), $now->format('Y-m-d H:i:s')];
}

function bookili_service(PDO $pdo, int $salonId, int $serviceId): array
{
    $statement = $pdo->prepare('SELECT * FROM services WHERE id = :id AND salon_id = :salon_id AND is_active = 1');
    $statement->execute(['id' => $serviceId, 'salon_id' => $salonId]);
    $service = $statement->fetch();
    if (!$service) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        bookili_json_response(422, ['error' => 'Cette prestation n’est plus disponible.']);
    }
    return $service;
}

function bookili_selected_services(PDO $pdo, int $salonId, array $serviceIds): array
{
    if (!array_is_list($serviceIds) || count($serviceIds) < 1 || count($serviceIds) > 6) {
        bookili_json_response(422, ['error' => 'Choisissez entre 1 et 6 prestations.']);
    }
    $services = [];
    $seen = [];
    foreach ($serviceIds as $value) {
        $id = bookili_id($value);
        if (isset($seen[$id])) bookili_json_response(422, ['error' => 'Une prestation ne peut être ajoutée qu’une fois.']);
        $seen[$id] = true;
        $services[] = bookili_service($pdo, $salonId, $id);
    }
    $selection = bookili_combined_services($services);
    if (!$selection) {
        bookili_json_response(422, ['error' => 'Le cumul des prestations dépasse les limites autorisées.']);
    }
    return $selection;
}

function bookili_combined_services(array $services): ?array
{
    if (!$services || count($services) > 6) return null;
    $duration = array_sum(array_column($services, 'duration_minutes'));
    $price = array_sum(array_column($services, 'price_dzd'));
    $name = implode(' + ', array_column($services, 'name'));
    if ($duration > 1440 || $price > 10000000 || strlen($name) > 180) return null;
    return [
        'id' => (int) $services[0]['id'], 'name' => $name, 'duration_minutes' => $duration,
        'price_dzd' => $price, 'services' => $services, 'serviceIds' => array_map('intval', array_column($services, 'id')),
    ];
}

function bookili_save_appointment_services(PDO $pdo, int $appointmentId, array $selection): void
{
    $pdo->prepare('DELETE FROM appointment_services WHERE appointment_id = :id')->execute(['id' => $appointmentId]);
    $insert = $pdo->prepare(
        'INSERT INTO appointment_services (appointment_id, position, service_id, service_name, duration_minutes, price_dzd)
         VALUES (:appointment, :position, :service, :name, :duration, :price)'
    );
    foreach ($selection['services'] as $position => $service) {
        $insert->execute([
            'appointment' => $appointmentId, 'position' => $position, 'service' => $service['id'],
            'name' => $service['name'], 'duration' => $service['duration_minutes'], 'price' => $service['price_dzd'],
        ]);
    }
}

function bookili_schedule_pause(array $row, string $opensAt, string $closesAt): array|false
{
    $start = $row['pause_starts_at'] ?? '';
    $end = $row['pause_ends_at'] ?? '';
    if ($start === '' && $end === '') return ['pause_starts_at' => null, 'pause_ends_at' => null];
    if (!is_string($start) || !preg_match('/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/D', $start)
        || !is_string($end) || !preg_match('/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/D', $end)
        || $opensAt >= $start || $start >= $end || $end >= $closesAt) {
        return false;
    }
    return ['pause_starts_at' => $start, 'pause_ends_at' => $end];
}

function bookili_staff_services(PDO $pdo, array $salonIds): array
{
    $ids = implode(',', array_fill(0, count($salonIds), '?'));
    $statement = $pdo->prepare(
        "SELECT ss.staff_id, ss.service_id FROM staff_services ss
         INNER JOIN staff_members m ON m.id = ss.staff_id
         WHERE m.salon_id IN ($ids) ORDER BY ss.staff_id, ss.service_id"
    );
    $statement->execute($salonIds);
    $skills = [];
    foreach ($statement as $row) $skills[$row['staff_id']][] = (int) $row['service_id'];
    return $skills;
}

function bookili_schedules(PDO $pdo, array $salonIds, DateTimeImmutable $from, DateTimeImmutable $until, int $excludeId = 0): array
{
    $schedules = array_fill_keys($salonIds, ['staff' => []]);
    $ids = implode(',', array_fill(0, count($salonIds), '?'));
    $first = $from->format('Y-m-d');
    $last = $until->format('Y-m-d');
    $statement = $pdo->prepare("SELECT * FROM salon_hours WHERE salon_id IN ($ids)");
    $statement->execute($salonIds);
    foreach ($statement as $row) {
        $schedules[$row['salon_id']]['hours'][$row['weekday']] = $row;
    }
    $statement = $pdo->prepare(
        "SELECT salon_id, closure_date FROM salon_closures WHERE salon_id IN ($ids) AND closure_date BETWEEN ? AND ?"
    );
    $statement->execute([...$salonIds, $first, $last]);
    foreach ($statement as $row) {
        $schedules[$row['salon_id']]['closed'][$row['closure_date']] = true;
    }
    $skills = bookili_staff_services($pdo, $salonIds);
    $statement = $pdo->prepare(
        "SELECT m.salon_id, m.id, m.name, h.weekday, h.opens_at, h.closes_at, h.pause_starts_at, h.pause_ends_at
         FROM staff_members m LEFT JOIN staff_hours h ON h.staff_id = m.id
         WHERE m.salon_id IN ($ids) AND m.is_active = 1 ORDER BY " . BOOKILI_STAFF_ORDER
    );
    $statement->execute($salonIds);
    foreach ($statement as $row) {
        $schedules[$row['salon_id']]['staff'][$row['id']] = ['id' => (int) $row['id'], 'name' => $row['name']];
        if (isset($skills[$row['id']])) $schedules[$row['salon_id']]['skills'][$row['id']] = $skills[$row['id']];
        if ($row['weekday'] !== null) $schedules[$row['salon_id']]['staffHours'][$row['id']][$row['weekday']] = $row;
    }
    $statement = $pdo->prepare(
        "SELECT m.salon_id, a.staff_id, a.start_date, a.end_date FROM staff_absences a
         INNER JOIN staff_members m ON m.id = a.staff_id
         WHERE m.salon_id IN ($ids) AND m.is_active = 1 AND a.start_date <= ? AND a.end_date >= ?"
    );
    $statement->execute([...$salonIds, $last, $first]);
    foreach ($statement as $row) {
        $schedules[$row['salon_id']]['absences'][$row['staff_id']][] = [$row['start_date'], $row['end_date']];
    }
    $statement = $pdo->prepare(
        "SELECT salon_id, staff_id, starts_at, ends_at FROM appointments
         WHERE salon_id IN ($ids) AND status = 'confirmed' AND id <> ? AND starts_at < ? AND ends_at > ?"
    );
    $statement->execute([...$salonIds, $excludeId, $until->modify('+1 day')->format('Y-m-d'), $first]);
    foreach ($statement as $row) {
        $date = max($first, substr($row['starts_at'], 0, 10));
        $end = min($last, substr($row['ends_at'], 0, 10));
        while ($date <= $end) {
            $schedules[$row['salon_id']]['busy'][$date][] = $row;
            if ($date === $end) break;
            $date = $from->modify($date)->modify('+1 day')->format('Y-m-d');
        }
    }
    return $schedules;
}

function bookili_staff_absent(array $schedule, int $staffId, string $date): bool
{
    foreach ($schedule['absences'][$staffId] ?? [] as [$first, $last]) {
        if ($date >= $first && $date <= $last) return true;
    }
    return false;
}

// One combined selection for a booking; shortest matching service per person in the directory.
function bookili_staff_choices(array $schedule, array $selections): array
{
    $choices = [];
    foreach (array_keys($schedule['staff']) ?: [0] as $id) {
        $skills = $schedule['skills'][$id] ?? null;
        foreach ($selections as $selection) {
            if ($skills !== null && array_diff($selection['serviceIds'], $skills)) continue;
            $choices[$id] = $selection;
            break;
        }
    }
    return $choices;
}

// Each start time maps to a concrete collaborator, or null for a salon without a team.
function bookili_day_slots(array $schedule, DateTimeImmutable $day, array $choices, int $staffId, bool $firstOnly = false): array
{
    if ($staffId && !isset($schedule['staff'][$staffId])) {
        bookili_json_response(422, ['error' => 'Ce collaborateur n’est plus disponible.']);
    }
    $date = $day->format('Y-m-d');
    $weekday = $day->format('N');
    $hours = $schedule['hours'][$weekday] ?? null;
    if (!$hours || isset($schedule['closed'][$date])) return [];
    $now = bookili_now();
    $slots = [];
    foreach ($choices as $id => $selection) {
        if ($staffId && $staffId !== $id) continue;
        $duration = (int) $selection['duration_minutes'];
        $memberHours = $id ? ($schedule['staffHours'][$id][$weekday] ?? null) : $hours;
        if (!$memberHours || bookili_staff_absent($schedule, $id, $date)) continue;
        $start = $day->modify(max($hours['opens_at'], $memberHours['opens_at']));
        $close = $day->modify(min($hours['closes_at'], $memberHours['closes_at']));
        $busy = [];
        foreach ($id ? [$hours, $memberHours] : [$hours] as $row) {
            if ($row['pause_starts_at'] !== null) {
                $busy[] = ["$date {$row['pause_starts_at']}", "$date {$row['pause_ends_at']}"];
            }
        }
        foreach ($schedule['busy'][$date] ?? [] as $row) {
            if (!$id || $row['staff_id'] === null || (int) $row['staff_id'] === $id) {
                $busy[] = [$row['starts_at'], $row['ends_at']];
            }
        }
        for (; $start < $close; $start = $start->modify('+15 minutes')) {
            if ($start <= $now) continue;
            $end = $start->modify("+$duration minutes");
            if ($end > $close) break;
            $from = $start->format('Y-m-d H:i:s');
            $to = $end->format('Y-m-d H:i:s');
            foreach ($busy as [$busyFrom, $busyTo]) {
                if ($from < $busyTo && $to > $busyFrom) continue 2;
            }
            $slots[$start->format('H:i')] ??= $id ?: null;
            if ($firstOnly) break;
        }
    }
    ksort($slots);
    return $slots;
}

function bookili_next_slots(PDO $pdo, array $selections, DateTimeImmutable $from, int $staffId = 0, int $excludeId = 0): array
{
    $limit = bookili_now()->setTime(0, 0)->modify('+60 days');
    $found = [];
    // Load a week at a time only for salons still missing a match.
    while ($selections && $from <= $limit) {
        $until = min($limit, $from->modify('+6 days'));
        $schedules = bookili_schedules($pdo, array_keys($selections), $from, $until, $excludeId);
        foreach ($selections as $id => $options) {
            $choices = bookili_staff_choices($schedules[$id], $options);
            if (!$choices || ($staffId && !isset($choices[$staffId]))) {
                unset($selections[$id]);
                continue;
            }
            for ($day = $from; $day <= $until; $day = $day->modify('+1 day')) {
                $slots = bookili_day_slots($schedules[$id], $day, $choices, $staffId, true);
                if (!$slots) continue;
                $time = array_key_first($slots);
                $found[$id] = ['date' => $day->format('Y-m-d'), 'time' => $time, 'staffId' => $slots[$time]]
                    + ($choices[$slots[$time] ?? 0]['preview'] ?? []);
                unset($selections[$id]);
                break;
            }
        }
        $from = $until->modify('+1 day');
    }
    return $found;
}

function bookili_services_by_appointment(PDO $pdo, array $ids): array
{
    if (!$ids) return [];
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $statement = $pdo->prepare(
        "SELECT appointment_id, service_id, service_name, duration_minutes, price_dzd FROM appointment_services
         WHERE appointment_id IN ($placeholders) ORDER BY appointment_id, position"
    );
    $statement->execute($ids);
    $services = [];
    foreach ($statement as $row) {
        $services[$row['appointment_id']][] = [
            'id' => (int) $row['service_id'], 'name' => $row['service_name'],
            'duration_minutes' => (int) $row['duration_minutes'], 'price_dzd' => (int) $row['price_dzd'],
        ];
    }
    return $services;
}

function bookili_appointment_services(PDO $pdo, int $appointmentId): array
{
    $statement = $pdo->prepare(
        'SELECT service_id, service_name, duration_minutes, price_dzd FROM appointment_services
         WHERE appointment_id = :id ORDER BY position'
    );
    $statement->execute(['id' => $appointmentId]);
    return $statement->fetchAll();
}

function bookili_consistent_service_details(array $appointment, array $services): bool
{
    if (!$services || count($services) > 6) return false;
    $duration = 0;
    $price = 0;
    $names = [];
    foreach ($services as $service) {
        if (trim($service['service_name']) === '' || (int) $service['duration_minutes'] < 1 || (int) $service['price_dzd'] < 0) return false;
        $duration += (int) $service['duration_minutes'];
        $price += (int) $service['price_dzd'];
        $names[] = $service['service_name'];
    }
    $timezone = new DateTimeZone('Africa/Algiers');
    $start = new DateTimeImmutable($appointment['starts_at'], $timezone);
    $end = new DateTimeImmutable($appointment['ends_at'], $timezone);
    return implode(' + ', $names) === $appointment['service_name']
        && $duration * 60 === $end->getTimestamp() - $start->getTimestamp()
        && $price === (int) $appointment['price_dzd'];
}

function bookili_notification_service_details(array $appointment): string
{
    $services = $appointment['services'];
    if (!$services) return '';
    if (!bookili_consistent_service_details($appointment, $services)) {
        error_log('BOOKILI notification: inconsistent service details for appointment ' . $appointment['id']);
        return "\nLe détail des prestations est indisponible. Consultez votre espace client ou contactez l’établissement.\n";
    }
    if (count($services) === 1) return '';

    $lines = array_map(static fn(array $service): string =>
        '- ' . $service['service_name'] . ' : ' . (int) $service['duration_minutes'] . ' min, '
        . number_format((int) $service['price_dzd'], 0, ',', ' ') . ' DA', $services);
    return "\nDétail des prestations :\n" . implode("\n", $lines) . "\n";
}

function bookili_queue_email(PDO $pdo, array $appointment, string $kind, DateTimeImmutable $sendAt): void
{
    $formattedDate = (new DateTimeImmutable($appointment['starts_at'], new DateTimeZone('Africa/Algiers')))
        ->format('d/m/Y à H:i');
    $salonPhone = $appointment['salon_phone'] ?: 'Non renseigné';
    $price = number_format((int) $appointment['price_dzd'], 0, ',', ' ') . ' DA';
    $serviceDetails = $appointment['service_details'];
    $details = "Établissement : {$appointment['salon_name']}\nPrestation : {$appointment['service_name']}\n{$serviceDetails}Date et heure : {$formattedDate}\nAdresse : {$appointment['address']}, {$appointment['city']}\nTéléphone : {$salonPhone}\nPrix à régler sur place : {$price} (aucun paiement en ligne).\n";
    if (in_array($kind, ['confirmation', 'rescheduled'], true) && trim($appointment['booking_message']) !== '') {
        $details .= "\nMessage de {$appointment['salon_name']} :\n{$appointment['booking_message']}\n";
    }
    $content = match ($kind) {
        'confirmation' => ["Votre rendez-vous BOOKILI est confirmé", "Bonjour {$appointment['first_name']},\n\nVotre rendez-vous est confirmé.\n\n{$details}\nConnectez-vous à BOOKILI pour retrouver vos rendez-vous dans votre espace client. Si votre professionnel a créé votre compte, choisissez « Mot de passe oublié » sur la page Mon compte pour définir votre mot de passe."],
        'rescheduled' => ["Votre rendez-vous BOOKILI a été modifié", "Bonjour {$appointment['first_name']},\n\nLa modification de votre rendez-vous est confirmée.\n\n{$details}\nConnectez-vous à BOOKILI pour retrouver vos rendez-vous dans votre espace client."],
        'cancelled' => ["Votre rendez-vous BOOKILI a été annulé", "Bonjour {$appointment['first_name']},\n\nVotre rendez-vous du {$formattedDate} chez {$appointment['salon_name']} a été annulé. Aucun paiement n’a été effectué.\n{$serviceDetails}\nConnectez-vous à BOOKILI pour retrouver vos rendez-vous dans votre espace client."],
        'reminder_7d' => ["Rappel BOOKILI : rendez-vous dans une semaine", "Bonjour {$appointment['first_name']},\n\nPetit rappel : votre rendez-vous BOOKILI aura lieu dans une semaine.\n\n{$details}\nNous vous attendons bientôt !"],
        'reminder_1d' => ["Rappel BOOKILI : rendez-vous demain", "Bonjour {$appointment['first_name']},\n\nPetit rappel : votre rendez-vous BOOKILI aura lieu demain.\n\n{$details}\nNous vous attendons bientôt !"],
    };
    $statement = $pdo->prepare(
        'INSERT INTO notification_outbox
          (appointment_id, appointment_version, kind, recipient, subject, message_body, send_after)
         VALUES (:appointment_id, :version, :kind, :recipient, :subject, :message_body, :send_after)'
    );
    $statement->execute([
        'appointment_id' => $appointment['id'],
        'version' => $appointment['notification_version'],
        'kind' => $kind,
        'recipient' => $appointment['email'],
        'subject' => $content[0],
        'message_body' => $content[1],
        'send_after' => $sendAt->format('Y-m-d H:i:s'),
    ]);
}

function bookili_ics_escape(string $value): string
{
    return str_replace(
        ["\\", "\r\n", "\r", "\n", ",", ";"],
        ["\\\\", "\\n", "\\n", "\\n", "\\,", "\\;"],
        $value
    );
}

function bookili_ics_fold_line(string $line): string
{
    $characters = preg_split('//u', $line, -1, PREG_SPLIT_NO_EMPTY);
    if ($characters === false) throw new RuntimeException('Calendar text is not valid UTF-8.');
    $folded = [];
    $current = '';
    $bytes = 0;
    foreach ($characters as $character) {
        $characterBytes = strlen($character);
        if ($bytes + $characterBytes > 75) {
            $folded[] = $current;
            $current = ' ' . $character;
            $bytes = $characterBytes + 1;
        } else {
            $current .= $character;
            $bytes += $characterBytes;
        }
    }
    $folded[] = $current;
    return implode("\r\n", $folded);
}

function bookili_appointment_calendar_event(array $appointment): string
{
    $algiers = new DateTimeZone('Africa/Algiers');
    $utc = new DateTimeZone('UTC');
    $start = (new DateTimeImmutable($appointment['starts_at'], $algiers))->setTimezone($utc);
    $end = (new DateTimeImmutable($appointment['ends_at'], $algiers))->setTimezone($utc);
    $staffName = trim((string) ($appointment['staff_name'] ?? '')) ?: 'Non attribué';
    $price = number_format((int) $appointment['price_dzd'], 0, ',', ' ') . ' DA';
    $serviceDetails = isset($appointment['services']) ? trim(bookili_notification_service_details($appointment)) : '';
    $description = implode("\n", [
        'Prestation : ' . $appointment['service_name'],
        ...($serviceDetails !== '' ? [$serviceDetails] : []),
        'Collaborateur : ' . $staffName,
        'Tarif : ' . $price . ', paiement sur place',
    ]);
    $lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//BOOKILI//Rendez-vous//FR',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:appointment-' . $appointment['id'] . '-salon-' . $appointment['salon_id'] . '@bookili.com',
        'DTSTAMP:' . (new DateTimeImmutable('now', $utc))->format('Ymd\THis\Z'),
        'DTSTART:' . $start->format('Ymd\THis\Z'),
        'DTEND:' . $end->format('Ymd\THis\Z'),
        'SUMMARY:' . bookili_ics_escape($appointment['service_name'] . ' - ' . $appointment['salon_name']),
        'LOCATION:' . bookili_ics_escape($appointment['address'] . ', ' . $appointment['city']),
        'DESCRIPTION:' . bookili_ics_escape($description),
        'STATUS:CONFIRMED',
        'END:VEVENT',
        'END:VCALENDAR',
    ];
    return implode("\r\n", array_map('bookili_ics_fold_line', $lines)) . "\r\n";
}

function bookili_queue_appointment_emails(PDO $pdo, int $appointmentId, string $event): void
{
    $statement = $pdo->prepare(
        'SELECT b.id, b.notification_version, b.status, b.starts_at, b.ends_at, b.service_name, b.price_dzd,
                a.email, c.first_name, s.name AS salon_name, s.city, s.address, s.phone_number AS salon_phone,
                s.booking_message
         FROM appointments b
         INNER JOIN accounts a ON a.id = b.client_id
         INNER JOIN client_profiles c ON c.account_id = b.client_id
         INNER JOIN salons s ON s.id = b.salon_id
         WHERE b.id = :id'
    );
    $statement->execute(['id' => $appointmentId]);
    $appointment = $statement->fetch();
    if (!$appointment || !filter_var($appointment['email'], FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Appointment notification recipient is invalid.');
    }
    $appointment['services'] = bookili_appointment_services($pdo, $appointmentId);
    $appointment['service_details'] = bookili_notification_service_details($appointment);

    $now = bookili_now();
    $eventTime = new DateTimeImmutable($appointment['starts_at'], new DateTimeZone('Africa/Algiers'));
    bookili_queue_email($pdo, $appointment, $event, $now);
    if ($event === 'cancelled') return;

    foreach (['reminder_7d' => '-7 days', 'reminder_1d' => '-1 day'] as $kind => $interval) {
        $sendAt = $eventTime->modify($interval);
        if ($sendAt > $now) {
            bookili_queue_email($pdo, $appointment, $kind, $sendAt);
        }
    }
}
