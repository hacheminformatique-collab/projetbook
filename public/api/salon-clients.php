<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

function bookili_client_fields(PDO $pdo, int $salonId, bool $includeHidden = false): array
{
    $statement = $pdo->prepare(
        'SELECT id, label, field_type, is_required, is_active FROM salon_client_fields
         WHERE salon_id = ?' . ($includeHidden ? '' : ' AND is_active = 1') . ' ORDER BY id'
    );
    $statement->execute([$salonId]);
    $fields = [];
    foreach ($statement as $row) {
        $fields[] = [
            'id' => (int) $row['id'], 'label' => $row['label'], 'type' => $row['field_type'],
            'required' => (bool) $row['is_required'], 'active' => (bool) $row['is_active'],
        ];
    }
    return $fields;
}

function bookili_save_client_values(PDO $pdo, int $salonId, int $clientId, mixed $values): void
{
    $fields = array_column(bookili_client_fields($pdo, $salonId), null, 'id');
    if (!is_array($values) || array_diff_key($values, $fields)) {
        $pdo->rollBack();
        bookili_json_response(422, ['error' => 'Champ inconnu ou masqué. Actualisez la fiche client.']);
    }
    $save = $pdo->prepare(
        'INSERT INTO salon_client_values (salon_id, client_id, field_id, field_value) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE field_value = VALUES(field_value)'
    );
    $clear = $pdo->prepare('DELETE FROM salon_client_values WHERE salon_id = ? AND client_id = ? AND field_id = ?');
    foreach ($fields as $id => $field) {
        $provided = array_key_exists($id, $values);
        if (!$provided && !$field['required']) continue;
        $value = $provided ? $values[$id] : '';
        if (!is_string($value) || str_contains($value, "\0") || !preg_match('/^.{0,255}$/uD', $value)) {
            $pdo->rollBack();
            bookili_json_response(422, ['error' => "Vérifiez « {$field['label']} » (255 caractères maximum)."]);
        }
        $value = trim($value);
        if ($value === '') {
            if ($field['required']) {
                $pdo->rollBack();
                bookili_json_response(422, ['error' => "Renseignez le champ obligatoire « {$field['label']} »."]);
            }
            $clear->execute([$salonId, $clientId, $id]);
            continue;
        }
        if ($field['type'] === 'date') bookili_calendar_date($value);
        if ($field['type'] === 'yes_no' && !in_array($value, ['yes', 'no'], true)) {
            $pdo->rollBack();
            bookili_json_response(422, ['error' => "Choisissez Oui ou Non pour « {$field['label']} »."]);
        }
        $save->execute([$salonId, $clientId, $id, $value]);
    }
}

function bookili_client_statistics_fields(array $data): array
{
    $type = $data['clientType'] ?? null;
    $wilaya = $data['wilaya'] ?? null;
    if (!in_array($type, ['', 'woman', 'man', 'child', 'other'], true)
        || ($wilaya !== '' && !bookili_valid_wilaya($wilaya))) {
        bookili_json_response(422, ['error' => 'Vérifiez la catégorie de clientèle et la wilaya de résidence.']);
    }
    return ['clientType' => $type === '' ? null : $type, 'wilaya' => $wilaya === '' ? null : $wilaya];
}

function bookili_new_client_fields(mixed $data): array
{
    if (!is_array($data)) bookili_json_response(422, ['error' => 'Informations du client invalides.']);
    $client = [
        'firstName' => bookili_required_text($data, 'firstName', 100),
        'lastName' => bookili_required_text($data, 'lastName', 100),
        'email' => bookili_normalize_email($data),
        'phone' => bookili_required_text($data, 'phone', 32),
        'dateOfBirth' => bookili_required_text($data, 'dateOfBirth', 10),
        'customFields' => $data['customFields'] ?? [],
    ];
    $birthDate = bookili_calendar_date($client['dateOfBirth']);
    if (!bookili_valid_phone($client['phone']) || strlen(preg_replace('/\D/', '', $client['phone'])) < 8
        || $birthDate > bookili_now() || $birthDate->format('Y') < 1000) {
        bookili_json_response(422, ['error' => 'Vérifiez le téléphone et la date de naissance du client.']);
    }
    return $client + bookili_client_statistics_fields($data + ['clientType' => '', 'wilaya' => '']);
}

function bookili_create_client(PDO $pdo, int $salonId, array $client, bool $manual): int
{
    try {
        $pdo->prepare(
            "INSERT INTO accounts (email, password_hash, role, status) VALUES (?, ?, 'client', 'active')"
        )->execute([$client['email'], password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT)]);
    } catch (PDOException $error) {
        if (($error->errorInfo[1] ?? null) !== 1062) throw $error;
        $pdo->rollBack();
        bookili_json_response(409, ['error' => 'Cette adresse e-mail est déjà utilisée. Recherchez la fiche dans votre salon, y compris dans « Fiches supprimées », ou demandez au client de réserver depuis son compte.']);
    }
    $id = (int) $pdo->lastInsertId();
    $pdo->prepare(
        'INSERT INTO client_profiles (account_id, first_name, last_name, date_of_birth, phone_number)
         VALUES (?, ?, ?, ?, ?)'
    )->execute([$id, $client['firstName'], $client['lastName'], $client['dateOfBirth'], $client['phone']]);
    $pdo->prepare(
        'INSERT INTO client_marketing_preferences (account_id, consent, updated_at) VALUES (?, 0, ?)'
    )->execute([$id, bookili_now()->format('Y-m-d H:i:s')]);
    $pdo->prepare('INSERT INTO salon_clients (salon_id, client_id, added_manually, client_type, wilaya_code) VALUES (?, ?, ?, ?, ?)')
        ->execute([$salonId, $id, (int) $manual, $client['clientType'], $client['wilaya']]);
    bookili_save_client_values($pdo, $salonId, $id, $client['customFields']);
    return $id;
}

function bookili_booking_client(PDO $pdo, int $salonId, int $clientId): int
{
    $statement = $pdo->prepare(
        "SELECT a.id FROM accounts a INNER JOIN salon_clients sc ON sc.client_id = a.id
         WHERE a.id = ? AND sc.salon_id = ? AND sc.merged_into IS NULL AND sc.deleted_at IS NULL
         AND a.role = 'client' AND a.status = 'active' FOR UPDATE"
    );
    $statement->execute([$clientId, $salonId]);
    if (!$statement->fetchColumn()) {
        $pdo->rollBack();
        bookili_json_response(404, ['error' => 'Client introuvable ou compte indisponible.']);
    }
    return $clientId;
}

function bookili_salon_client_list(PDO $pdo, int $salonId, string $query, int $page, string $view): array
{
    $agenda = $view === 'agenda';
    $deleted = $view === 'deleted';
    $params = ['salon' => $salonId, 'now' => bookili_now()->format('Y-m-d H:i:s')];
    $where = $agenda ? " AND a.status = 'active'" : '';
    $confirmed = $agenda ? '' : " AND b.status = 'confirmed'";
    $visibility = $deleted ? 'sc.deleted_at IS NOT NULL' : 'sc.deleted_at IS NULL';
    $having = $agenda || $deleted ? '1 = 1' : '(COUNT(b.id) > 0 OR MAX(sc.added_manually) = 1 OR MAX(sc.merged_into) IS NOT NULL)';
    $searchJoin = '';
    if ($query !== '') {
        // Search every linked identity, but count visits for the entire local record.
        $searchJoin = ' INNER JOIN client_profiles p ON p.account_id = sc.client_id INNER JOIN accounts u ON u.id = sc.client_id';
        $having .= " AND MAX(LOCATE(:name, CONCAT(p.first_name, ' ', p.last_name)) > 0
                          OR LOCATE(:email, u.email) > 0
                          OR LOCATE(:phone, REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(p.phone_number, ' ', ''), '-', ''), '.', ''), '(', ''), ')', '')) > 0) = 1";
        $phone = preg_match('/^[+0-9\s().-]+$/D', $query) ? preg_replace('/[^0-9+]/', '', $query) : $query;
        $params += ['name' => $query, 'email' => $query, 'phone' => $phone !== '' ? $phone : $query];
    }
    $sql = "SELECT c.account_id AS id, c.first_name, c.last_name, c.phone_number, c.date_of_birth, a.email,
                   COUNT(b.id) AS appointment_count, MAX(b.starts_at) AS latest_appointment,
                   MAX(CASE WHEN b.ends_at <= :now THEN b.starts_at END) AS latest_visit,
                   MAX(sc.merged_into IS NOT NULL) AS has_links, MAX(sc.deleted_at) AS deleted_at
            FROM salon_clients sc
            INNER JOIN client_profiles c ON c.account_id = COALESCE(sc.merged_into, sc.client_id)
            INNER JOIN accounts a ON a.id = c.account_id AND a.role = 'client' $where
            LEFT JOIN appointments b ON b.salon_id = sc.salon_id AND b.client_id = sc.client_id $confirmed
            $searchJoin
            WHERE sc.salon_id = :salon AND $visibility
            GROUP BY c.account_id, c.first_name, c.last_name, c.phone_number, c.date_of_birth, a.email
            HAVING $having";
    if (!$agenda) {
        $statement = $pdo->prepare("SELECT COUNT(*) FROM ($sql) matched");
        $statement->execute($params);
        $total = (int) $statement->fetchColumn();
    }
    $order = $agenda ? 'latest_appointment DESC, c.last_name, c.first_name, c.account_id LIMIT 20'
        : 'c.last_name, c.first_name, c.account_id LIMIT 51 OFFSET ' . (($page - 1) * 50);
    if ($deleted) $order = 'deleted_at DESC, ' . $order;
    $statement = $pdo->prepare("$sql ORDER BY $order");
    $statement->execute($params);
    $clients = $statement->fetchAll();
    foreach ($clients as &$client) {
        $client['id'] = (int) $client['id'];
        $client['appointment_count'] = (int) $client['appointment_count'];
        if (!$agenda) unset($client['date_of_birth'], $client['latest_appointment']);
    }
    unset($client);
    if ($agenda) return ['clients' => $clients];
    return [
        'clients' => array_slice($clients, 0, 50), 'hasMore' => count($clients) > 50,
        'total' => $total, 'page' => $page, 'query' => $query,
    ];
}
