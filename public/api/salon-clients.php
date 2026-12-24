<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

function bookili_new_client_fields(mixed $data): array
{
    if (!is_array($data)) bookili_json_response(422, ['error' => 'Informations du client invalides.']);
    $client = [
        'firstName' => bookili_required_text($data, 'firstName', 100),
        'lastName' => bookili_required_text($data, 'lastName', 100),
        'email' => bookili_normalize_email($data),
        'phone' => bookili_required_text($data, 'phone', 32),
        'dateOfBirth' => bookili_required_text($data, 'dateOfBirth', 10),
    ];
    $birthDate = bookili_calendar_date($client['dateOfBirth']);
    if (!bookili_valid_phone($client['phone']) || strlen(preg_replace('/\D/', '', $client['phone'])) < 8
        || $birthDate > bookili_now() || $birthDate->format('Y') < 1000) {
        bookili_json_response(422, ['error' => 'Vérifiez le téléphone et la date de naissance du client.']);
    }
    return $client;
}

function bookili_create_client(PDO $pdo, array $client): int
{
    try {
        $pdo->prepare(
            "INSERT INTO accounts (email, password_hash, role, status) VALUES (?, ?, 'client', 'active')"
        )->execute([$client['email'], password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT)]);
    } catch (PDOException $error) {
        if (($error->errorInfo[1] ?? null) !== 1062) throw $error;
        $pdo->rollBack();
        bookili_json_response(409, ['error' => 'Cette adresse e-mail est déjà utilisée. Recherchez la fiche dans votre salon ou demandez au client de réserver depuis son compte.']);
    }
    $id = (int) $pdo->lastInsertId();
    $pdo->prepare(
        'INSERT INTO client_profiles (account_id, first_name, last_name, date_of_birth, phone_number)
         VALUES (?, ?, ?, ?, ?)'
    )->execute([$id, $client['firstName'], $client['lastName'], $client['dateOfBirth'], $client['phone']]);
    $pdo->prepare(
        'INSERT INTO client_marketing_preferences (account_id, consent, updated_at) VALUES (?, 0, ?)'
    )->execute([$id, bookili_now()->format('Y-m-d H:i:s')]);
    return $id;
}

function bookili_salon_client_list(PDO $pdo, int $salonId, string $query, int $page, bool $agenda = false): array
{
    $params = ['salon' => $salonId, 'now' => bookili_now()->format('Y-m-d H:i:s')];
    $where = $agenda ? " AND a.status = 'active'" : '';
    $confirmed = $agenda ? '' : " AND b.status = 'confirmed'";
    $having = $agenda ? '1 = 1' : '(COUNT(b.id) > 0 OR MAX(sc.added_manually) = 1 OR MAX(sc.merged_into) IS NOT NULL)';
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
                   MAX(sc.merged_into IS NOT NULL) AS has_links
            FROM salon_clients sc
            INNER JOIN client_profiles c ON c.account_id = COALESCE(sc.merged_into, sc.client_id)
            INNER JOIN accounts a ON a.id = c.account_id AND a.role = 'client' $where
            LEFT JOIN appointments b ON b.salon_id = sc.salon_id AND b.client_id = sc.client_id $confirmed
            $searchJoin
            WHERE sc.salon_id = :salon
            GROUP BY c.account_id, c.first_name, c.last_name, c.phone_number, c.date_of_birth, a.email
            HAVING $having";
    if (!$agenda) {
        $statement = $pdo->prepare("SELECT COUNT(*) FROM ($sql) matched");
        $statement->execute($params);
        $total = (int) $statement->fetchColumn();
    }
    $order = $agenda ? 'latest_appointment DESC, c.last_name, c.first_name, c.account_id LIMIT 20'
        : 'c.last_name, c.first_name, c.account_id LIMIT 51 OFFSET ' . (($page - 1) * 50);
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
