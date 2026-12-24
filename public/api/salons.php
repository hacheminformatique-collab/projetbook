<?php
declare(strict_types=1);
require_once __DIR__ . '/review-functions.php';
bookili_require_method('GET');

try {
    $pdo = bookili_database();
    if (($_GET['view'] ?? '') === 'cities') {
        $query = $_GET['q'] ?? '';
        if (!is_string($query) || strlen($query) > 400) {
            bookili_json_response(422, ['error' => 'La recherche de ville est invalide.']);
        }
        $query = trim($query);
        if (strlen($query) < 2) bookili_json_response(200, ['cities' => []]);
        $pattern = strtr($query, ['!' => '!!', '%' => '!%', '_' => '!_']) . '%';
        $statement = $pdo->prepare(
            "SELECT DISTINCT s.city FROM salons s
             INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
             INNER JOIN accounts a ON a.id = p.account_id
             WHERE s.is_public = 1 AND a.status = 'active' AND a.role = 'professional'
             AND EXISTS (SELECT 1 FROM salon_hours h WHERE h.salon_id = s.id)
             AND EXISTS (SELECT 1 FROM services v WHERE v.salon_id = s.id AND v.is_active = 1)
             AND s.city LIKE :query ESCAPE '!'
             ORDER BY s.city LIMIT 10"
        );
        $statement->execute(['query' => $pattern]);
        bookili_json_response(200, ['cities' => array_column($statement->fetchAll(), 'city')]);
    }
    if (isset($_GET['id'])) {
        $salon = bookili_public_salon($pdo, bookili_id($_GET['id']));
        $statement = $pdo->prepare(
            'SELECT id, name, category, duration_minutes, price_dzd FROM services
             WHERE salon_id = :id AND is_active = 1 ORDER BY ' . BOOKILI_SERVICE_ORDER
        );
        $statement->execute(['id' => $salon['id']]);
        $services = $statement->fetchAll();
        $statement = $pdo->prepare(
            "SELECT id, category, title, details FROM salon_profile_entries
             WHERE salon_id = :id AND status = 'approved' ORDER BY category, created_at, id"
        );
        $statement->execute(['id' => $salon['id']]);
        $profileEntries = $statement->fetchAll();
        $statement = $pdo->prepare(
            "SELECT id, position FROM salon_photos
             WHERE salon_id = :id AND status = 'approved' ORDER BY position, id"
        );
        $statement->execute(['id' => $salon['id']]);
        $photos = $statement->fetchAll();
        $statement = $pdo->prepare('SELECT weekday, opens_at, closes_at, pause_starts_at, pause_ends_at FROM salon_hours WHERE salon_id = :id ORDER BY weekday');
        $statement->execute(['id' => $salon['id']]);
        bookili_json_response(200, [
            'salon' => $salon, 'services' => $services, 'hours' => $statement->fetchAll(),
            'profileEntries' => $profileEntries, 'photos' => $photos,
            'reviewSummary' => bookili_review_summaries($pdo, [$salon['id']])[$salon['id']] ?? null,
        ]);
    }

    $query = $_GET['q'] ?? '';
    $city = $_GET['ville'] ?? '';
    $wilaya = $_GET['wilaya'] ?? '';
    $category = $_GET['categorie'] ?? '';
    $sort = $_GET['tri'] ?? '';
    $page = isset($_GET['page']) ? bookili_id($_GET['page']) : 1;
    if (!is_string($query) || strlen($query) > 400 || !is_string($city) || strlen($city) > 400
        || !is_string($wilaya) || !is_string($category) || !in_array($sort, ['', 'prix'], true) || $page > 10000
        || ($wilaya !== '' && !preg_match('/^(0[1-9]|[1-4][0-9]|5[0-8])$/D', $wilaya))
        || ($category !== '' && !in_array($category, [...BOOKILI_SERVICE_CATEGORIES, 'cadeau'], true))) {
        bookili_json_response(422, ['error' => 'Les filtres de recherche sont invalides.']);
    }
    // Gift-card sales are not yet available; never return unrelated services.
    if ($category === 'cadeau') bookili_json_response(200, ['salons' => [], 'hasMore' => false]);

    $sql = " FROM salons s
            INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
            INNER JOIN accounts a ON a.id = p.account_id
            INNER JOIN services v ON v.salon_id = s.id AND v.is_active = 1
            WHERE s.is_public = 1 AND a.status = 'active' AND a.role = 'professional'
            AND EXISTS (SELECT 1 FROM salon_hours h WHERE h.salon_id = s.id)";
    $params = [];
    if ($category !== '') {
        $sql .= ' AND v.category = :category';
        $params['category'] = $category;
    }
    if ($wilaya !== '') {
        $sql .= ' AND s.wilaya_code = :wilaya';
        $params['wilaya'] = $wilaya;
    }
    if (trim($city) !== '') {
        $sql .= ' AND s.city = :city';
        $params['city'] = trim($city);
    }
    if (trim($query) !== '') {
        $term = trim($query);
        $categoryTerms = [
            'coiffure' => 'coiffeur', 'coiffeur' => 'coiffeur', 'coiffeuse' => 'coiffeur',
            'barbier' => 'barbier', 'barber' => 'barbier', 'manucure' => 'manucure', 'ongles' => 'manucure',
            'institut de beauté' => 'institut', 'esthétique' => 'institut', 'esthetique' => 'institut',
            'bien-être' => 'bien-etre', 'bien-etre' => 'bien-etre', 'maquillage' => 'maquillage',
            'spa' => 'spa', 'massage' => 'massage',
        ];
        $queryCategory = $categoryTerms[strtolower($term)] ?? null;
        $sql .= " AND (s.name LIKE :salon_query ESCAPE '!' OR s.city LIKE :city_query ESCAPE '!'
                 OR v.name LIKE :service_query ESCAPE '!'";
        if ($queryCategory !== null) {
            $sql .= ' OR v.category = :query_category';
            $params['query_category'] = $queryCategory;
        }
        $sql .= ')';
        $pattern = '%' . strtr($term, ['!' => '!!', '%' => '!%', '_' => '!_']) . '%';
        $params += ['salon_query' => $pattern, 'city_query' => $pattern, 'service_query' => $pattern];
    }
    $order = $sort === 'prix' ? 'from_price ASC, s.name, s.id' : 's.name, s.id';
    $statement = $pdo->prepare(
        "SELECT s.id, s.name, s.city, s.wilaya_code, s.address,
                (SELECT photo.id FROM salon_photos photo
                 WHERE photo.salon_id = s.id AND photo.status = 'approved'
                 ORDER BY photo.position, photo.id LIMIT 1) AS presentation_photo_id,
                MIN(v.price_dzd) AS from_price
         $sql GROUP BY s.id, s.name, s.city, s.wilaya_code, s.address
         ORDER BY $order LIMIT 21 OFFSET " . (($page - 1) * 20)
    );
    $statement->execute($params);
    $salons = $statement->fetchAll();
    $hasMore = count($salons) > 20;
    if ($hasMore) array_pop($salons);
    if ($salons) {
        // Keep all matching services: the shortest one may not be offered by the first available member.
        $ids = implode(',', array_map('intval', array_column($salons, 'id')));
        $statement = $pdo->prepare(
            "SELECT s.id, v.id AS serviceId, v.name AS serviceName, v.duration_minutes, v.price_dzd
             $sql AND s.id IN ($ids) ORDER BY v.duration_minutes, v.price_dzd, v.display_order IS NULL, v.display_order, v.id"
        );
        $statement->execute($params);
        $services = [];
        foreach ($statement as $row) {
            $services[$row['id']][] = [
                'serviceIds' => [(int) $row['serviceId']], 'duration_minutes' => (int) $row['duration_minutes'],
                'preview' => ['serviceId' => $row['serviceId'], 'serviceName' => $row['serviceName'], 'price' => $row['price_dzd']],
            ];
        }
        $next = bookili_next_slots($pdo, $services, bookili_now()->setTime(0, 0));
        $summaries = bookili_review_summaries($pdo, array_column($salons, 'id'));
        foreach ($salons as &$salon) {
            $id = $salon['id'];
            $salon['nextSlot'] = $next[$id] ?? null;
            $salon['reviewSummary'] = $summaries[$id] ?? null;
        }
        unset($salon);
    }
    bookili_json_response(200, ['salons' => $salons, 'hasMore' => $hasMore]);
} catch (Throwable $error) {
    bookili_database_error($error);
}
