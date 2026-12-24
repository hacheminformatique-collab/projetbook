<?php
declare(strict_types=1);

require_once __DIR__ . '/booking.php';

const BOOKILI_WAITLIST_ROWS = "
    SELECT w.*, s.name AS salon_name, s.waitlist_enabled,
           (s.is_public = 1 AND owner.status = 'active' AND owner.role = 'professional') AS published,
           m.name AS staff_name, a.email, c.first_name, c.last_name, c.phone_number,
           (sc.client_id IS NOT NULL AND sc.deleted_at IS NULL AND sc.merged_into IS NULL) AS can_book
    FROM waitlist_entries w
    INNER JOIN salons s ON s.id = w.salon_id
    INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
    INNER JOIN accounts owner ON owner.id = p.account_id
    INNER JOIN accounts a ON a.id = w.client_id AND a.role = 'client' AND a.status = 'active'
    INNER JOIN client_profiles c ON c.account_id = w.client_id
    LEFT JOIN salon_clients sc ON sc.salon_id = w.salon_id AND sc.client_id = w.client_id
    LEFT JOIN staff_members m ON m.id = w.staff_id AND m.salon_id = w.salon_id";

function bookili_waitlist_possible(array $schedule, DateTimeImmutable $day, array $choices, int $staffId): bool
{
    // Only an occupied slot can be freed: keep closures, breaks, absences and skills.
    unset($schedule['busy']);
    return (bool) bookili_day_slots($schedule, $day, $choices, $staffId, true);
}

function bookili_waitlist_service_key(array $serviceIds): string
{
    sort($serviceIds, SORT_NUMERIC);
    return implode(',', $serviceIds);
}

function bookili_matching_waitlist(PDO $pdo, int $salonId, int $clientId, string $date, array $serviceIds): ?int
{
    $statement = $pdo->prepare(
        'SELECT w.id FROM waitlist_entries w
         INNER JOIN waitlist_services i ON i.entry_id = w.id
         WHERE w.salon_id = ? AND w.client_id = ? AND w.requested_date = ?
         GROUP BY w.id HAVING GROUP_CONCAT(i.service_id ORDER BY i.service_id) = ?'
    );
    $statement->execute([$salonId, $clientId, $date, bookili_waitlist_service_key($serviceIds)]);
    $id = $statement->fetchColumn();
    return $id === false ? null : (int) $id;
}

function bookili_waitlist_offers(PDO $pdo, array $rows, bool $professional): array
{
    if (!$rows) return [];
    $ids = implode(',', array_fill(0, count($rows), '?'));
    $statement = $pdo->prepare(
        "SELECT i.entry_id, v.id, v.name, v.is_active, v.duration_minutes, v.price_dzd
         FROM waitlist_services i INNER JOIN waitlist_entries w ON w.id = i.entry_id
         INNER JOIN services v ON v.id = i.service_id AND v.salon_id = w.salon_id
         WHERE i.entry_id IN ($ids) ORDER BY i.entry_id, i.position"
    );
    $statement->execute(array_column($rows, 'id'));
    $services = [];
    foreach ($statement as $row) $services[$row['entry_id']][] = $row;

    $entries = [];
    $byDate = [];
    foreach ($rows as $row) {
        $id = (int) $row['id'];
        $items = $services[$id] ?? [];
        $selection = bookili_combined_services($items);
        $visible = $professional || (bool) $row['published'];
        $active = $selection && !in_array(0, array_column($items, 'is_active'));
        $paused = !$row['waitlist_enabled'] || !$active || (!$row['published'] && !($professional && $row['can_book']));
        $entries[$id] = [
            'id' => $id, 'date' => $row['requested_date'], 'salonId' => (int) $row['salon_id'],
            'salonName' => $visible ? $row['salon_name'] : null,
            'serviceName' => $visible && ($professional || $active) ? $selection['name'] ?? null : null,
            'serviceIds' => $visible && $active ? $selection['serviceIds'] : [],
            'staffName' => $visible ? $row['staff_name'] : null,
            'joinedBySalon' => (bool) $row['joined_by_salon'], 'notifiedAt' => $row['notified_at'],
            'mailFailed' => !$row['notified_at'] && (int) $row['mail_attempts'] >= 5,
            'paused' => $paused, 'slot' => null,
        ];
        if ($professional) {
            $entries[$id]['client'] = [
                'id' => (int) $row['client_id'], 'first_name' => $row['first_name'],
                'last_name' => $row['last_name'], 'phone_number' => $row['phone_number'],
            ];
            $entries[$id]['canBook'] = (bool) $row['can_book'];
        }
        if (!$paused) $byDate[$row['requested_date']][$row['salon_id']][$id] = [(int) $row['staff_id'], $selection];
    }

    foreach ($byDate as $date => $salons) {
        $day = new DateTimeImmutable($date, new DateTimeZone('Africa/Algiers'));
        $schedules = bookili_schedules($pdo, array_keys($salons), $day, $day);
        foreach ($salons as $salonId => $requests) {
            $schedule = $schedules[$salonId];
            foreach ($requests as $id => [$staffId, $selection]) {
                $choices = bookili_staff_choices($schedule, [$selection]);
                if (!$choices || ($staffId && !isset($choices[$staffId]))) {
                    $entries[$id]['paused'] = true;
                    continue;
                }
                $slots = bookili_day_slots($schedule, $day, $choices, $staffId, true);
                if (!$slots) continue;
                $time = array_key_first($slots);
                $assigned = $slots[$time];
                $entries[$id]['slot'] = [
                    'time' => $time, 'staffId' => $assigned, 'staffName' => $schedule['staff'][$assigned]['name'] ?? null,
                    'duration' => $selection['duration_minutes'], 'price' => $selection['price_dzd'],
                ];
            }
        }
    }
    return array_values($entries);
}
