<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

$method = bookili_booking_method();
try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['client']);
    $clientId = (int) $account['id'];
    if ($method === 'POST') {
        $data = bookili_read_json();
        $salonId = bookili_id($data['salonId'] ?? null);
        if (!is_bool($data['favorite'] ?? null)) {
            bookili_json_response(422, ['error' => 'Choix de favori invalide.']);
        }
        if ($data['favorite']) {
            bookili_public_salon($pdo, $salonId);
            $statement = $pdo->prepare(
                'INSERT INTO client_favorites (client_id, salon_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE salon_id = salon_id'
            );
        } else {
            $statement = $pdo->prepare('DELETE FROM client_favorites WHERE client_id = ? AND salon_id = ?');
        }
        $statement->execute([$clientId, $salonId]);
        bookili_json_response(200, ['favorite' => $data['favorite']]);
    }
    $statement = $pdo->prepare(
        "SELECT s.id, s.name, s.city FROM client_favorites f
         INNER JOIN salons s ON s.id = f.salon_id
         INNER JOIN professional_profiles p ON p.id = s.professional_profile_id
         INNER JOIN accounts a ON a.id = p.account_id
         WHERE f.client_id = ? AND s.is_public = 1 AND a.status = 'active' AND a.role = 'professional'
         ORDER BY f.created_at DESC, s.id"
    );
    $statement->execute([$clientId]);
    bookili_json_response(200, ['salons' => $statement->fetchAll()]);
} catch (Throwable $error) {
    bookili_database_error($error);
}
