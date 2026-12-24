<?php
declare(strict_types=1);

require_once __DIR__ . '/notification-http.php';

$pdo = bookili_database();
verify(!$pdo->query('SELECT 1 FROM accounts LIMIT 1')->fetchColumn(), 'Use a fresh disposable database.');
$pdo->beginTransaction();
$pdo->exec("INSERT INTO accounts (id, email, password_hash, role, status) VALUES
    (1, 'owner@example.test', '', 'professional', 'active'), (2, 'client@example.test', '', 'client', 'active'),
    (3, 'inactive@example.test', '', 'client', 'suspended')");
$pdo->exec("INSERT INTO professional_profiles (id, account_id, display_name) VALUES (1, 1, 'Test')");
$salon = $pdo->prepare("INSERT INTO salons (id, professional_profile_id, name, wilaya_code, city, address, is_public)
                        VALUES (?, 1, ?, '19', 'Sétif', 'Rue de test', 1)");
$service = $pdo->prepare("INSERT INTO services (id, salon_id, name, category, duration_minutes, price_dzd)
                          VALUES (?, ?, 'Coupe', 'coiffeur', ?, 1500)");
$hours = $pdo->prepare("INSERT INTO salon_hours (salon_id, weekday, opens_at, closes_at) VALUES (?, ?, ?, '11:00')");
$tomorrow = bookili_now()->modify('+1 day');
for ($id = 1; $id <= 52; $id++) {
    $salon->execute([$id, sprintf('Salon %02d', $id)]);
    $service->execute([$id, $id, $id === 1 ? 90 : 30]);
    $hours->execute([$id, $tomorrow->format('N'), [51 => '09:00', 52 => '08:00'][$id] ?? '10:00']);
}
$pdo->exec("INSERT INTO services (salon_id, name, category, duration_minutes, price_dzd) VALUES
    (1, 'Coloration', 'coiffeur', 15, 300), (50, 'Coupe courte', 'coiffeur', 15, 900)");
$day = $tomorrow->format('Y-m-d');
$pdo->exec("INSERT INTO salon_closures (salon_id, closure_date) VALUES (2, '$day')");
$visit = $pdo->prepare("INSERT INTO appointments (salon_id, client_id, service_id, service_name, price_dzd, starts_at, ends_at, booking_source)
                        VALUES (?, ?, ?, 'Coupe', 1500, ?, ?, ?)");
$visit->execute([52, 2, 52, "$day 08:00", "$day 09:15", 'online']);
$review = $pdo->prepare("INSERT INTO appointment_reviews (appointment_id, welcome, cleanliness, atmosphere, quality, submitted_at, status)
                         VALUES (?, ?, ?, ?, ?, NOW(), ?)");
$vote = static function (int $id, array $scores, string $status = 'approved', string $source = 'online', int $client = 2)
    use ($pdo, $visit, $review): void {
    $visit->execute([$id, $client, $id, '2020-01-01 10:00', '2020-01-01 10:30', $source]);
    $review->execute([$pdo->lastInsertId(), ...$scores, $status]);
};
$perfect = [5, 5, 5, 5];
$vote(1, $perfect, 'pending');
$vote(1, $perfect, 'rejected');
$vote(1, $perfect, 'approved', 'salon');
$vote(1, $perfect, 'approved', 'online', 3);
$vote(2, [4, 4, 3, 3]);
$vote(3, [4, 3, 3, 3]);
$vote(4, [4, 4, 4, 4]);
$vote(50, $perfect);
$vote(50, $perfect);
for ($i = 0; $i < 4; $i++) $vote(51, [5, 5, 4, 4]);
$vote(51, [5, 4, 4, 4]); // 4.45 before rounding.
$vote(52, $perfect);
$pdo->commit();

$guest = curl_init();
curl_setopt_array($guest, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]);
$search = static function (string $filters) use ($guest): array {
    [$status, $result] = request($guest, "salons.php?q=Coupe&ville=Setif&wilaya=19&categorie=coiffeur&$filters");
    verify($status === 200, "Search failed: $filters");
    return $result;
};
$ids = static fn(array $result): array => array_column($result['salons'], 'id');
$best = $search('tri=note');
verify($best['hasMore'] && array_slice($ids($best), 0, 7) === [50, 52, 51, 4, 2, 3, 1]
    && $best['salons'][6]['reviewSummary'] === null, 'Wrong rating order or non-public reviews included.');
$popular = $search('tri=popularite&note=3.5');
verify(!$popular['hasMore'] && $ids($popular) === [51, 50, 52, 4, 2]
    && array_column(array_column($popular['salons'], 'reviewSummary'), 'total') === [5, 2, 1, 1, 1],
    'Popularity must count published reviews once, independently of matching services.');
$summary = $popular['salons'][0]['reviewSummary'];
verify($summary['score'] === 4.5 && $summary === request($guest, 'salons.php?id=51')[1]['reviewSummary'],
    'Directory and salon ratings disagree.');
verify($ids($search('note=4.5')) === [50, 51, 52], 'The threshold must include the displayed 4.5.');
verify($ids($search('tri=prix&note=4')) === [50, 4, 51, 52], 'Price sorting lost the rating filter.');
verify($ids($search('tri=disponibilite&note=4.5')) === [51, 52, 50], 'Wrong filtered slot order.');

$pages = array_map(static fn($page) => $search("tri=disponibilite&page=$page"), [1, 2, 3, 4]);
verify(array_column($pages, 'hasMore') === [true, true, false, false]
    && array_map(static fn($page) => count($page['salons']), $pages) === [20, 20, 12, 0]
    && array_merge(...array_map($ids, $pages)) === [51, 52, ...range(3, 50), 2, 1],
    'Availability must be ordered across the entire directory before pagination.');
verify($pages[0]['salons'][1]['nextSlot']['time'] === '09:15' && $pages[2]['salons'][11]['nextSlot'] === null,
    'The preview must respect bookings and exclude unrelated services.');
foreach (['tri[]=note', 'note[]=4', 'note=4.2', 'note=4abc'] as $invalid) {
    verify(request($guest, "salons.php?$invalid")[0] === 422, "Invalid filter accepted: $invalid");
}
echo "Directory passed: public ratings, popularity, thresholds, prices and availability across pages.\n";
