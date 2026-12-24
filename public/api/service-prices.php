<?php
declare(strict_types=1);

require_once __DIR__ . '/booking.php';

function bookili_record_prices(PDO $pdo, int $salonId, int $actor, string $operation, int $amount, array $changes,
    ?string $key = null, ?string $hash = null): void
{
    $pdo->prepare(
        'INSERT INTO service_price_batches (salon_id, actor_id, operation, amount, request_key, request_hash, changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    )->execute([$salonId, $actor, $operation, $amount, $key, $hash, bookili_now()->format('Y-m-d H:i:s')]);
    $batchId = $pdo->lastInsertId();
    $insert = $pdo->prepare(
        'INSERT INTO service_price_changes (batch_id, service_id, service_name, old_price_dzd, new_price_dzd)
         VALUES (?, ?, ?, ?, ?)'
    );
    foreach ($changes as $change) {
        $insert->execute([$batchId, $change['id'], $change['name'], $change['oldPrice'], $change['newPrice']]);
    }
}

function bookili_price_history(PDO $pdo, int $salonId, int $page): array
{
    if ($page > 10000) bookili_json_response(422, ['error' => 'Page invalide.']);
    $statement = $pdo->prepare(
        'SELECT id, operation, amount, changed_at AS changedAt FROM service_price_batches
         WHERE salon_id = ? ORDER BY id DESC LIMIT 11 OFFSET ' . (($page - 1) * 10)
    );
    $statement->execute([$salonId]);
    $batches = $statement->fetchAll();
    $hasMore = count($batches) > 10;
    if ($hasMore) array_pop($batches);
    if ($batches) {
        $ids = implode(',', array_fill(0, count($batches), '?'));
        $statement = $pdo->prepare(
            "SELECT batch_id, service_id AS id, service_name AS name, old_price_dzd AS oldPrice, new_price_dzd AS newPrice
             FROM service_price_changes WHERE batch_id IN ($ids) ORDER BY service_name, service_id"
        );
        $statement->execute(array_column($batches, 'id'));
        $lines = [];
        foreach ($statement as $row) $lines[$row['batch_id']][] = $row;
        foreach ($batches as &$batch) $batch['changes'] = $lines[$batch['id']];
        unset($batch);
    }
    return ['history' => $batches, 'hasMore' => $hasMore];
}

function bookili_change_prices(PDO $pdo, int $actor, array $data): void
{
    $preview = $data['action'] === 'preview_prices';
    $operation = $data['operation'] ?? null;
    $amount = $data['amount'] ?? null;
    $items = $data['items'] ?? null;
    $key = $data['requestKey'] ?? null;
    if (!is_int($amount) || !match ($operation) {
        'set' => $amount >= 0 && $amount <= 10000000,
        'delta' => $amount !== 0 && $amount >= -10000000 && $amount <= 10000000,
        'percent' => $amount !== 0 && $amount >= -10000 && $amount <= 1000000000,
        default => false,
    }) {
        bookili_json_response(422, ['error' => 'Vérifiez le montant en DA ou le pourcentage de variation.']);
    }
    if (!$preview && (!is_string($key) || !preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D', $key))) {
        bookili_json_response(422, ['error' => 'Identifiant de modification invalide.']);
    }
    if (!is_array($items) || !array_is_list($items) || !$items) {
        bookili_json_response(422, ['error' => 'Choisissez les prestations à modifier.']);
    }
    $versions = [];
    foreach ($items as $item) {
        $id = bookili_id($item['id'] ?? null);
        if (isset($versions[$id]) || !is_int($item['version'] ?? null) || $item['version'] < 1) {
            bookili_json_response(422, ['error' => 'Chaque prestation doit être sélectionnée une seule fois avec sa version.']);
        }
        $versions[$id] = $item['version'];
    }
    ksort($versions, SORT_NUMERIC);
    $hash = hash('sha256', json_encode([$operation, $amount, $versions], JSON_THROW_ON_ERROR));
    bookili_rate_limit($pdo, 'service-prices', 120);
    $pdo->beginTransaction();
    $salonId = (int) bookili_own_salon($pdo, $actor, !$preview)['id'];
    if (!$preview) {
        $statement = $pdo->prepare('SELECT request_hash FROM service_price_batches WHERE salon_id = ? AND request_key = ?');
        $statement->execute([$salonId, $key]);
        $previous = $statement->fetchColumn();
        if ($previous !== false) {
            $pdo->commit();
            if ($previous !== $hash) {
                bookili_json_response(409, ['error' => 'Cette demande a déjà été utilisée pour un autre changement.']);
            }
            return;
        }
    }

    $ids = implode(',', array_fill(0, count($versions), '?'));
    $statement = $pdo->prepare(
        "SELECT id, name, is_active, price_dzd, catalog_version FROM services
         WHERE salon_id = ? AND id IN ($ids) ORDER BY " . BOOKILI_SERVICE_SETTINGS_ORDER . ($preview ? '' : ' FOR UPDATE')
    );
    $statement->execute([$salonId, ...array_keys($versions)]);
    $services = $statement->fetchAll();
    if (count($services) !== count($versions)) {
        $pdo->rollBack();
        bookili_json_response(409, ['error' => 'Une prestation est introuvable dans votre catalogue. Actualisez la liste.']);
    }
    $changes = [];
    foreach ($services as $service) {
        if ((int) $service['catalog_version'] !== $versions[$service['id']]) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => 'Le catalogue a changé. Aucun tarif modifié. Actualisez la liste et vérifiez le nouvel aperçu.']);
        }
        $before = (int) $service['price_dzd'];
        // Hundredths of a percent; round the final price to the nearest whole dinar.
        $after = match ($operation) {
            'percent' => intdiv($before * (10000 + $amount) + 5000, 10000),
            'delta' => $before + $amount,
            'set' => $amount,
        };
        if ($after < 0 || $after > 10000000) {
            $pdo->rollBack();
            bookili_json_response(422, ['error' => "« {$service['name']} » : le tarif doit rester entre 0 et 10 000 000 DA. Aucun tarif modifié."]);
        }
        if ($before === $after) continue;
        $changes[] = ['id' => (int) $service['id'], 'name' => $service['name'], 'active' => (bool) $service['is_active'],
            'oldPrice' => $before, 'newPrice' => $after];
    }
    if (!$changes) {
        $pdo->rollBack();
        bookili_json_response(422, ['error' => 'Aucun prix ne change après arrondi au dinar. Modifiez votre sélection ou la valeur.']);
    }
    if ($preview) {
        $pdo->commit();
        bookili_json_response(200, ['changes' => $changes]);
    }
    $update = $pdo->prepare('UPDATE services SET price_dzd = ?, catalog_version = catalog_version + 1 WHERE id = ? AND salon_id = ?');
    foreach ($changes as $change) $update->execute([$change['newPrice'], $change['id'], $salonId]);
    bookili_record_prices($pdo, $salonId, $actor, $operation, $amount, $changes, $key, $hash);
    $pdo->commit();
}
