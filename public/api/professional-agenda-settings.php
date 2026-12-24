<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

$method = bookili_booking_method();
$data = $method === 'POST' ? bookili_read_json() : [];

try {
    $pdo = bookili_database();
    $account = bookili_require_role($pdo, ['professional']);
    if ($method === 'POST') {
        $settings = $data['settings'] ?? null;
        $keys = [...BOOKILI_AGENDA_FIELDS, 'showAddButton'];
        if (!is_array($settings) || array_diff(array_keys($settings), [...$keys, 'showColors', 'fieldOrder'])
            || array_diff($keys, array_keys($settings))) {
            bookili_json_response(422, ['error' => 'Vérifiez les options d’affichage de l’agenda.']);
        }
        if (array_key_exists('showColors', $settings)) $keys[] = 'showColors';
        foreach ($keys as $key) {
            if (!is_bool($settings[$key])) {
                bookili_json_response(422, ['error' => 'Chaque option de l’agenda doit être activée ou désactivée.']);
            }
        }
        if (array_key_exists('fieldOrder', $settings) && !bookili_valid_agenda_order($settings['fieldOrder'])) {
            bookili_json_response(422, ['error' => 'Chaque information doit figurer une seule fois dans l’ordre d’affichage.']);
        }
        $pdo->beginTransaction();
        $salon = bookili_own_salon($pdo, (int) $account['id'], true);
        // A form already open before the upgrade only knows the original visibility switches.
        $settings += bookili_agenda_settings($salon);
        $pdo->prepare(
            'UPDATE salons SET agenda_show_time = :time, agenda_show_client = :client,
             agenda_show_services = :services, agenda_show_note = :note,
             agenda_show_add_button = :add_button, agenda_show_colors = :colors, agenda_field_order = :field_order
             WHERE id = :id'
        )->execute([
            'time' => (int) $settings['showTime'], 'client' => (int) $settings['showClient'],
            'services' => (int) $settings['showServices'], 'note' => (int) $settings['showNote'],
            'colors' => (int) $settings['showColors'], 'field_order' => implode(',', $settings['fieldOrder']),
            'add_button' => (int) $settings['showAddButton'], 'id' => $salon['id'],
        ]);
        $pdo->commit();
    } else {
        $settings = bookili_agenda_settings(bookili_own_salon($pdo, (int) $account['id']));
    }
    bookili_json_response(200, [
        'settings' => $settings,
        'message' => $method === 'POST' ? 'Affichage de l’agenda enregistré.' : null,
    ]);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
