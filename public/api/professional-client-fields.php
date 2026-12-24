<?php
declare(strict_types=1);
require_once __DIR__ . '/salon-clients.php';

$method = bookili_booking_method();
$data = $method === 'POST' ? bookili_read_json() : [];

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['professional']);
    if ($method === 'POST') {
        $id = isset($data['id']) ? bookili_id($data['id']) : null;
        $label = bookili_required_text($data, 'label', 320);
        $type = $data['type'] ?? null;
        $required = $data['required'] ?? null;
        $active = $data['active'] ?? null;
        if (!preg_match('/^[^\x00-\x1F\x7F]{1,80}$/uD', $label) || !in_array($type, ['text', 'date', 'yes_no'], true)
            || !is_bool($required) || !is_bool($active)) {
            bookili_json_response(422, ['error' => 'Vérifiez le nom du champ (80 caractères maximum), son format et ses options.']);
        }
        bookili_rate_limit($pdo, 'salon-client-fields', 120);
        $pdo->beginTransaction();
        $salon = bookili_own_salon($pdo, (int) $account['id'], true);
        $statement = $pdo->prepare('SELECT id FROM salon_client_fields WHERE salon_id = ? AND label = ? AND id <> ?');
        $statement->execute([$salon['id'], $label, $id ?? 0]);
        if ($statement->fetchColumn()) {
            $pdo->rollBack();
            bookili_json_response(409, ['error' => 'Un champ porte déjà ce nom. Vérifiez aussi les champs masqués.']);
        }
        if ($id === null) {
            $pdo->prepare(
                'INSERT INTO salon_client_fields (salon_id, label, field_type, is_required, is_active) VALUES (?, ?, ?, ?, ?)'
            )->execute([$salon['id'], $label, $type, (int) $required, (int) $active]);
        } else {
            $statement = $pdo->prepare('SELECT field_type FROM salon_client_fields WHERE salon_id = ? AND id = ?');
            $statement->execute([$salon['id'], $id]);
            $existing = $statement->fetchColumn();
            if ($existing === false) {
                $pdo->rollBack();
                bookili_json_response(404, ['error' => 'Champ introuvable dans votre établissement.']);
            }
            if ($existing !== $type) {
                $pdo->rollBack();
                bookili_json_response(422, ['error' => 'Pour utiliser un autre format, masquez ce champ et créez-en un nouveau.']);
            }
            $pdo->prepare(
                'UPDATE salon_client_fields SET label = ?, is_required = ?, is_active = ? WHERE salon_id = ? AND id = ?'
            )->execute([$label, (int) $required, (int) $active, $salon['id'], $id]);
        }
        $pdo->commit();
    } else {
        $salon = bookili_own_salon($pdo, (int) $account['id']);
    }
    bookili_json_response(200, ['fields' => bookili_client_fields($pdo, (int) $salon['id'], true)]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
