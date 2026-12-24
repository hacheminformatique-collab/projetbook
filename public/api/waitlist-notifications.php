<?php
declare(strict_types=1);

require_once __DIR__ . '/waitlist-functions.php';
require_once __DIR__ . '/mailer.php';

function bookili_waitlist_email(array $entry, string $recipient): array
{
    $slot = $entry['slot'];
    $query = http_build_query([
        'serviceIds' => implode(',', $entry['serviceIds']), 'date' => $entry['date'],
        'time' => $slot['time'], 'staffId' => $slot['staffId'],
    ]);
    $url = bookili_mail_base_url() . '/salons/' . $entry['salonId'] . '?' . $query;
    $date = implode('/', array_reverse(explode('-', $entry['date'])));
    $staff = $slot['staffName'] ? " avec {$slot['staffName']}" : '';
    $price = number_format((int) $slot['price'], 0, ',', ' ');
    return [
        'recipient' => $recipient,
        'subject' => 'Liste d’attente BOOKILI : un créneau se libère',
        'message_body' => "Un créneau est disponible chez {$entry['salonName']} le {$date} à {$slot['time']} (heure d’Algérie){$staff}.\n"
            . "{$entry['serviceName']} · {$slot['duration']} min · {$price} DA\n\n"
            . "Vérifier et confirmer le rendez-vous :\n{$url}\n\n"
            . "Ce créneau n’est pas réservé. Les disponibilités et le tarif seront revérifiés avant confirmation.\n"
            . "C’est l’unique alerte pour cette demande. Retrouvez les disponibilités à jour dans votre espace client.",
    ];
}

function bookili_send_waitlist_alerts(PDO $pdo, string $sender): int
{
    $now = bookili_now();
    $nowText = $now->format('Y-m-d H:i:s');
    $pdo->prepare('DELETE FROM waitlist_entries WHERE requested_date < ?')->execute([$now->format('Y-m-d')]);
    $due = " WHERE w.mail_after <= ? AND w.joined_by_salon = 0 AND w.notified_at IS NULL AND w.mail_attempts < 5
             AND s.waitlist_enabled = 1 AND s.is_public = 1 AND owner.status = 'active' AND owner.role = 'professional'";
    $statement = $pdo->prepare(BOOKILI_WAITLIST_ROWS . $due . ' ORDER BY w.mail_after, w.id LIMIT 250');
    $statement->execute([$nowText]);
    $offers = bookili_waitlist_offers($pdo, $statement->fetchAll(), false);
    if (!$offers) return 0;

    // Rotate full days behind unchecked requests without delaying the next cron run.
    $waiting = array_column(array_filter($offers, static fn(array $row) => !$row['slot']), 'id');
    if ($waiting) {
        $ids = implode(',', array_fill(0, count($waiting), '?'));
        $pdo->prepare("UPDATE waitlist_entries SET mail_after = ? WHERE id IN ($ids) AND mail_after <= ?")
            ->execute([$nowText, ...$waiting, $nowText]);
    }

    $lockSalon = $pdo->prepare('SELECT id FROM salons WHERE id = ? FOR UPDATE');
    $reload = $pdo->prepare(BOOKILI_WAITLIST_ROWS . $due . ' AND w.id = ? FOR UPDATE');
    $update = $pdo->prepare('UPDATE waitlist_entries SET mail_attempts = ?, mail_after = ?, notified_at = ? WHERE id = ?');
    $sent = 0;
    $processed = 0;
    foreach ($offers as $offer) {
        if (!$offer['slot']) continue;
        if (++$processed > 25) break;
        // Confirm eligibility, availability and ownership under the same salon lock as booking.
        $pdo->beginTransaction();
        $lockSalon->execute([$offer['salonId']]);
        $reload->execute([$nowText, $offer['id']]);
        $row = $reload->fetch();
        $entry = $row ? bookili_waitlist_offers($pdo, [$row], false)[0] : null;
        if ($entry && $entry['slot']) {
            $email = bookili_waitlist_email($entry, $row['email']);
            $attempt = (int) $row['mail_attempts'] + 1;
            try {
                bookili_send_email($email, $sender);
                $notifiedAt = bookili_now()->format('Y-m-d H:i:s');
                $sent++;
            } catch (RuntimeException $error) {
                error_log('BOOKILI waitlist ' . $entry['id'] . ' delivery failed: ' . $error->getMessage());
                $notifiedAt = null;
            }
            $retry = !$notifiedAt && $attempt < 5 ? bookili_mail_retry_at($now, $attempt) : null;
            $update->execute([$attempt, $retry, $notifiedAt, $entry['id']]);
        }
        $pdo->commit();
    }
    return $sent;
}
