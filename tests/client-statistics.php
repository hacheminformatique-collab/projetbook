<?php
declare(strict_types=1);

// Run after professional-agenda.py on the same disposable installation.
require_once __DIR__ . '/notification-http.php';

$pdo = bookili_database();
[$owner, $csrf] = session($pdo, 'professional');
[$client] = session($pdo, 'client');
$guest = curl_init();
curl_setopt_array($guest, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]);
$endpoint = 'professional-client-statistics.php';
verify(request($guest, $endpoint)[0] === 401 && request($client, $endpoint)[0] === 403, 'Wrong report permissions.');
foreach (['view=missing', 'view=new&source=other', 'metric=invalid', 'from=2019-01-01&to=2020-12-31', 'page=0'] as $invalid) {
    verify(request($owner, "$endpoint?$invalid")[0] === 422, "Accepted $invalid.");
}
$report = static function (string $query) use ($endpoint, $owner): array {
    [$status, $response] = request($owner, "$endpoint?from=2020-01-01&to=2020-01-31&$query");
    verify($status === 200, "Report failed: $query");
    return $response;
};
$salon = $pdo->query('SELECT s.id, p.account_id FROM salons s INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
                      ORDER BY s.id LIMIT 1')->fetch();
$salonId = (int) $salon['id'];
$actor = (int) $salon['account_id'];
$otherSalon = (int) $pdo->query("SELECT id FROM salons WHERE id <> $salonId LIMIT 1")->fetchColumn();
$members = $pdo->query("SELECT client_id FROM salon_clients WHERE salon_id = $salonId ORDER BY client_id")->fetchAll(PDO::FETCH_COLUMN);
verify(count($members) === 3 && $otherSalon, 'Use the professional-agenda.py fixture.');
[$first, $alias, $third] = $members;
$service = (int) $pdo->query("SELECT id FROM services WHERE salon_id = $salonId AND category = 'coiffeur' ORDER BY id LIMIT 1")->fetchColumn();
$second = (int) $pdo->query("SELECT id FROM services WHERE salon_id = $salonId AND category = 'institut' LIMIT 1")->fetchColumn();
verify($service && $second, 'Missing service categories.');
$pdo->beginTransaction();
$pdo->exec("UPDATE salon_clients SET client_type = 'woman', wilaya_code = '16' WHERE salon_id = $salonId AND client_id = $first");
$pdo->exec("UPDATE salon_clients SET merged_into = $first, wilaya_code = '01' WHERE salon_id = $salonId AND client_id = $alias");
$pdo->exec("INSERT INTO salon_clients (salon_id, client_id) VALUES ($otherSalon, $third)");
$pdo->exec("INSERT INTO services (salon_id, name, category, duration_minutes, price_dzd) VALUES ($otherSalon, 'Autre', 'coiffeur', 30, 1000)");
$otherService = (int) $pdo->lastInsertId();
$visit = $pdo->prepare("INSERT INTO appointments (salon_id, client_id, service_id, service_name, price_dzd, starts_at, ends_at, booking_source, status)
                         VALUES (?, ?, ?, 'Coupe', 1000, ?, DATE_ADD(?, INTERVAL 30 MINUTE), ?, ?)");
$sale = $pdo->prepare("INSERT INTO cash_sales (salon_id, appointment_id, actor_id, request_key, request_hash, payment_method, total_dzd, recorded_at, voided_at)
                        VALUES (?, ?, ?, UUID(), REPEAT('0', 64), 'cash', ?, ?, ?)");
$line = $pdo->prepare('INSERT INTO cash_sale_lines (sale_id, item_kind, item_id, item_name, unit_price_dzd, quantity) VALUES (?, ?, ?, ?, ?, ?)');
$add = static function (int $id, string $start, ?string $source, ?int $amount, bool $mixed = false, ?string $recorded = null,
    bool $voided = false, string $status = 'confirmed') use ($pdo, $salonId, $actor, $service, $second, $visit, $sale, $line): void {
    $visit->execute([$salonId, $id, $service, $start, $start, $source, $status]);
    $appointment = (int) $pdo->lastInsertId();
    if ($amount === null) return;
    if ($mixed) {
        $pdo->exec("INSERT INTO appointment_services (appointment_id, position, service_id, service_name, duration_minutes, price_dzd)
                    VALUES ($appointment, 1, $service, 'Coupe', 15, 600), ($appointment, 2, $second, 'Soin', 15, 400)");
    }
    $sale->execute([$salonId, $appointment, $actor, $amount + ($mixed ? 400 : 0), $recorded ?? $start, $voided ? $start : null]);
    $ticket = (int) $pdo->lastInsertId();
    $line->execute([$ticket, 'service', $service, 'Coupe', $amount - ($mixed ? 400 : 0), 1]);
    if ($mixed) {
        $line->execute([$ticket, 'service', $second, 'Soin', 400, 1]);
        $line->execute([$ticket, 'product', 1, 'Produit', 200, 2]);
    }
};
$add($first, '2019-12-02 09:00', 'salon', null, status: 'no_show');
$add($first, '2020-01-01 09:00', 'salon', null, status: 'cancelled');
$add($alias, '2020-01-02 09:00', 'online', 1000, true);
$add($first, '2020-01-02 09:00', 'salon', null);
$add($first, '2020-01-02 12:00', 'salon', 600);
$add($first, '2020-01-05 09:00', 'salon', 1000);
$add($first, '2020-01-08 09:00', 'salon', 5000, voided: true);
$add($first, '2020-01-10 09:00', 'salon', 1000, true, '2020-02-01');
$add($third, '2020-01-03 09:00', null, 1800);
$add($third, '2020-01-17 09:00', 'online', 1800);
$visit->execute([$otherSalon, $third, $otherService, '2019-12-01', '2019-12-01', 'online', 'confirmed']);
$foreign = (int) $pdo->lastInsertId();
$sale->execute([$otherSalon, $foreign, $actor, 9000, '2020-01-31', null]);
$sale->execute([$salonId, null, $actor, 9999, '2020-01-02', null]);
$line->execute([$pdo->lastInsertId(), 'product', 1, 'Produit', 9999, 1]);
$pdo->commit();

foreach (['total' => [$third => 3600, $first => 3000], 'products' => [$first => 400],
          'services' => [$third => 3600, $first => 2600], 'visits' => [$first => 3, $third => 2]] as $metric => $expected) {
    verify(array_column($report("metric=$metric")['rows'], 'amount', 'id') === $expected, "Wrong $metric ranking.");
}
$new = $report('view=new');
verify($new['total'] === 2 && array_column($new['rows'], 'id') === [$third, $first], 'Wrong first appointments.');
verify($report('view=new&source=salon')['total'] === 0 && $report('view=new&source=unknown')['total'] === 1,
    'A later booking replaced the first source.');
$online = $report('view=new&source=online')['rows'];
verify(count($online) === 1 && $online[0]['id'] === $first && $online[0]['starts_at'] === '2020-01-02 09:00:00',
    'First booking on attached record not counted.');
verify(request($owner, "$endpoint?view=new&from=2020-01-04&to=2020-01-31")[1]['total'] === 0, 'Existing clients counted again.');
$frequency = array_column($report('view=frequency')['rows'], null, 'category');
verify($frequency['all']['total'] == 7.33 && $frequency['all']['woman'] === 4 && $frequency['all']['unknown'] === 14,
    'Wrong interval weighting or multiple visits counted per day.');
verify($frequency['coiffeur']['total'] == 7.33 && $frequency['institut']['total'] === 8, 'Missing multi-service category.');
$locations = $report('view=locations');
verify($locations['total'] === 2 && array_column($locations['rows'], 'wilaya') === [null, '16'], 'Wrong primary wilaya or unknown locations.');
$pdo->exec("UPDATE salon_clients SET deleted_at = NOW() WHERE salon_id = $salonId AND client_id = $third");
verify(array_column($report('metric=total')['rows'], 'id') === [$first] && $report('view=new')['total'] === 1,
    'Archived records still appear in the reports.');

$journal = 'professional-cancellations.php';
$entry = request($owner, $journal)[1]['appointments'][0];
$id = (int) $entry['id'];
$pdo->prepare('UPDATE appointments SET cancelled_at = ? WHERE id = ?')->execute([bookili_now()->modify('-31 days')->format('Y-m-d H:i:s'), $id]);
verify(!request($owner, $journal)[1]['appointments'], 'Old or undated cancellation included in the last 30 days.');
$rebook = ['action' => 'book', 'clientId' => $first, 'rebookFrom' => $id, 'serviceIds' => [$service],
    'date' => bookili_now()->modify('+14 days')->format('Y-m-d'), 'time' => '10:00', 'expectedPrice' => 3375, 'expectedDuration' => 45];
[$status, $response] = request($owner, 'appointments.php', $rebook, $csrf);
verify($status === 409 && str_contains($response['error'], 'annulation'), 'Expired cancellation reused.');
echo "Client reports passed: spending, visits, first appointments, intervals, locations, local grouping and cancellation window.\n";
