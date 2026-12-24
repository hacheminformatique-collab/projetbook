<?php
declare(strict_types=1);
require_once __DIR__ . '/waitlist-functions.php';
bookili_require_method('GET');

$salonId = bookili_id($_GET['salonId'] ?? null);
$serviceIdsValue = $_GET['serviceIds'] ?? null;
if ($serviceIdsValue !== null) {
    if (!is_string($serviceIdsValue) || !preg_match('/^[1-9][0-9]*(?:,[1-9][0-9]*){0,5}$/D', $serviceIdsValue)) {
        bookili_json_response(422, ['error' => 'Sélection de prestations invalide.']);
    }
    $serviceIds = explode(',', $serviceIdsValue);
} else {
    $serviceIds = [$_GET['serviceId'] ?? null];
}
$day = bookili_booking_date($_GET['date'] ?? null);
$excludeId = isset($_GET['appointmentId']) ? bookili_id($_GET['appointmentId']) : 0;
$staffId = isset($_GET['staffId']) ? bookili_id($_GET['staffId']) : 0;
$anyStaff = ($_GET['anyStaff'] ?? '') === '1';
$suggestNext = ($_GET['suggestNext'] ?? '') === '1';

try {
    $pdo = bookili_database();
    if ($excludeId) {
        $account = bookili_require_role($pdo, ['client', 'professional']);
        if ($account['role'] === 'professional') {
            $salon = bookili_own_salon($pdo, (int) $account['id']);
            if ((int) $salon['id'] !== $salonId) bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
            $statement = $pdo->prepare("SELECT id FROM appointments WHERE id = :id AND salon_id = :salon_id AND status = 'confirmed'");
            $statement->execute(['id' => $excludeId, 'salon_id' => $salonId]);
        } else {
            bookili_public_salon($pdo, $salonId);
            $statement = $pdo->prepare(
                "SELECT id FROM appointments WHERE id = :id AND salon_id = :salon_id AND client_id = :client_id AND status = 'confirmed'"
            );
            $statement->execute(['id' => $excludeId, 'salon_id' => $salonId, 'client_id' => $account['id']]);
        }
        if (!$statement->fetch()) bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
    } elseif (($_GET['professional'] ?? '') === '1') {
        $account = bookili_require_role($pdo, ['professional']);
        $salon = bookili_own_salon($pdo, (int) $account['id']);
        if ((int) $salon['id'] !== $salonId) bookili_json_response(404, ['error' => 'Établissement introuvable.']);
    } else $salon = bookili_public_salon($pdo, $salonId);
    $service = bookili_selected_services($pdo, $salonId, $serviceIds);
    $schedule = bookili_schedules($pdo, [$salonId], $day, $day, $excludeId)[$salonId];
    $choices = bookili_staff_choices($schedule, [$service]);
    $staff = [];
    foreach ($schedule['staff'] as $member) {
        $member['is_absent'] = bookili_staff_absent($schedule, $member['id'], $day->format('Y-m-d'));
        $member['is_qualified'] = isset($choices[$member['id']]);
        $staff[] = $member;
    }
    $chosen = !$staff || $staffId || $anyStaff;
    $slots = $chosen ? bookili_day_slots($schedule, $day, $choices, $staffId) : [];
    $waitlistAvailable = !$excludeId && $chosen && !$slots && $salon['waitlist_enabled']
        && bookili_waitlist_possible($schedule, $day, $choices, $staffId);
    $next = null;
    if ($chosen && !$slots && $suggestNext && $choices && (!$staffId || isset($choices[$staffId]))) {
        $next = bookili_next_slots($pdo, [$salonId => [$service]], $day->modify('+1 day'), $staffId, $excludeId)[$salonId] ?? null;
    }
    bookili_json_response(200, [
        'slots' => array_keys($slots), 'staff' => $staff, 'timezone' => 'Africa/Algiers',
        'staffBySlot' => (object) $slots, 'nextSlot' => $next, 'waitlistAvailable' => $waitlistAvailable,
    ]);
} catch (Throwable $error) {
    bookili_database_error($error);
}
