<?php
declare(strict_types=1);
require_once __DIR__ . '/booking.php';

function bookili_process_review_deadlines(PDO $pdo, DateTimeImmutable $now): void
{
    $current = $now->format('Y-m-d H:i:s');
    $cutoff = $now->modify('-7 days')->format('Y-m-d H:i:s');
    // Never approve text using a collation comparison: some non-empty strings compare equal to ''.
    $pdo->prepare(
        "UPDATE appointment_reviews r INNER JOIN appointments b ON b.id = r.appointment_id
         SET r.status = 'approved', r.moderated_at = ?, r.revision = r.revision + 1
         WHERE r.status = 'pending' AND r.submitted_at <= ? AND OCTET_LENGTH(r.review_text) = 0
           AND b.booking_source = 'online' AND b.status = 'confirmed'"
    )->execute([$current, $cutoff]);

    // Evening dispatch, including recent days missed by the cron, never before the appointment ends.
    $until = $now->format('H') >= 20 ? $now : $now->setTime(0, 0)->modify('-1 second');
    $statement = $pdo->prepare(
        "SELECT b.id, b.notification_version, b.starts_at, a.email, s.name
         FROM appointments b INNER JOIN salons s ON s.id = b.salon_id
         INNER JOIN accounts a ON a.id = b.client_id AND a.role = 'client' AND a.status = 'active'
         WHERE b.booking_source = 'online' AND b.status = 'confirmed' AND b.ends_at > ? AND b.ends_at <= ?
           AND NOT EXISTS (SELECT 1 FROM appointment_reviews r WHERE r.appointment_id = b.id)
           AND NOT EXISTS (SELECT 1 FROM notification_outbox n WHERE n.appointment_id = b.id AND n.kind = 'review_invitation'
                           AND (n.appointment_version = b.notification_version OR n.status = 'sent'))
         ORDER BY b.ends_at, b.id LIMIT 25"
    );
    $statement->execute([$cutoff, $until->format('Y-m-d H:i:s')]);
    $insert = $pdo->prepare(
        "INSERT INTO notification_outbox (appointment_id, appointment_version, kind, recipient, subject, message_body, send_after)
         VALUES (?, ?, 'review_invitation', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id"
    );
    foreach ($statement as $row) {
        $date = implode('/', array_reverse(explode('-', substr($row['starts_at'], 0, 10))));
        $insert->execute([$row['id'], $row['notification_version'], $row['email'], 'Votre avis sur votre rendez-vous BOOKILI',
            "Comment s’est passé votre rendez-vous du {$date} chez {$row['name']} ?\n"
            . "Vous avez 7 jours pour noter votre expérience et, si vous le souhaitez, laisser un commentaire.\n"
            . "Connectez-vous avec le compte utilisé pour réserver. Seuls les avis validés sont affichés, sans votre nom.", $current]);
    }
}

function bookili_notification_is_current(array $row, DateTimeImmutable $now): bool
{
    if ((int) $row['notification_version'] !== (int) $row['appointment_version']) return false;
    $kind = $row['kind'];
    if ($kind === 'cancelled') return $row['appointment_status'] === 'cancelled';
    if ($row['appointment_status'] !== 'confirmed') return false;
    if (str_starts_with($kind, 'reminder_')) return $row['starts_at'] > $now->format('Y-m-d H:i:s');
    if (!str_starts_with($kind, 'review_')) return true;
    if ($row['booking_source'] !== 'online' || $row['client_status'] !== 'active'
        || $row['client_role'] !== 'client' || $row['client_email'] !== $row['recipient']) return false;
    if ($kind === 'review_rejected') return $row['review_status'] === 'rejected';
    return $kind === 'review_invitation' && $row['review_status'] === null
        && $row['ends_at'] <= $now->format('Y-m-d H:i:s')
        && $row['ends_at'] > $now->modify('-7 days')->format('Y-m-d H:i:s');
}
