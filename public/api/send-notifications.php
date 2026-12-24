<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/booking.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/waitlist-notifications.php';
require_once __DIR__ . '/review-notifications.php';

try {
    $configuration = bookili_configuration();
    $sender = $configuration['mail_from'] ?? '';
    if (!is_string($sender) || filter_var($sender, FILTER_VALIDATE_EMAIL) === false
        || preg_match('/[\r\n\x00-\x20\x7f]/', $sender)) {
        throw new RuntimeException('Set a valid mail_from address in the private BOOKILI configuration.');
    }

    $pdo = bookili_database();
    $now = bookili_now();
    $nowText = $now->format('Y-m-d H:i:s');
    $expiredLease = $now->modify('-15 minutes')->format('Y-m-d H:i:s');
    bookili_process_review_deadlines($pdo, $now);

    // Scan without locking the queue index. Recheck each lease by primary key, in the same lock order as delivery.
    $expired = $pdo->prepare("SELECT id FROM notification_outbox WHERE status = 'sending' AND locked_at < ?");
    $expired->execute([$expiredLease]);
    $recover = $pdo->prepare(
        "UPDATE notification_outbox
         SET status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'retry' END, locked_at = NULL,
             last_error = CASE WHEN attempts >= 5 THEN 'Envoi interrompu cinq fois.' ELSE last_error END
         WHERE id = ? AND status = 'sending' AND locked_at < ?"
    );
    foreach ($expired as $row) $recover->execute([$row['id'], $expiredLease]);

    $due = "status IN ('queued', 'retry') AND send_after <= :due AND attempts < 5";
    $statement = $pdo->prepare(
        "SELECT id, appointment_id, appointment_version, kind, recipient, subject, message_body, attempts
         FROM notification_outbox WHERE $due ORDER BY send_after, id LIMIT 25"
    );
    $statement->execute(['due' => $nowText]);
    $emails = $statement->fetchAll();
    $claim = $pdo->prepare(
        "UPDATE notification_outbox SET status = 'sending', locked_at = :now, attempts = attempts + 1
         WHERE id = :id AND attempts = :attempts AND $due"
    );

    $sent = 0;
    $retried = 0;
    $skipped = 0;
    foreach ($emails as $email) {
        $lockedAt = bookili_now()->format('Y-m-d H:i:s');
        $claim->execute(['now' => $lockedAt, 'id' => $email['id'], 'attempts' => $email['attempts'], 'due' => $nowText]);
        if ($claim->rowCount() !== 1) continue;
        $email['attempts'] = (int) $email['attempts'] + 1;
        $pdo->beginTransaction();
        try {
            $statement = $pdo->prepare(
                'SELECT b.id, b.salon_id, b.status AS appointment_status, b.notification_version, b.starts_at, b.ends_at,
                        b.booking_source, a.status AS client_status, a.role AS client_role, a.email AS client_email, r.status AS review_status,
                        b.service_name, b.price_dzd, s.name AS salon_name, s.address, s.city, m.name AS staff_name
                 FROM appointments b
                 INNER JOIN salons s ON s.id = b.salon_id
                 INNER JOIN accounts a ON a.id = b.client_id
                 LEFT JOIN appointment_reviews r ON r.appointment_id = b.id
                 LEFT JOIN staff_members m ON m.id = b.staff_id AND m.salon_id = b.salon_id
                 WHERE b.id = :id FOR UPDATE'
            );
            $statement->execute(['id' => $email['appointment_id']]);
            $appointment = $statement->fetch();
            // The lease may have been recovered while this worker waited for the appointment lock.
            $statement = $pdo->prepare(
                "SELECT id FROM notification_outbox
                 WHERE id = :id AND status = 'sending' AND attempts = :attempts AND locked_at = :locked_at FOR UPDATE"
            );
            $statement->execute(['id' => $email['id'], 'attempts' => $email['attempts'], 'locked_at' => $lockedAt]);
            if (!$statement->fetch()) {
                $pdo->commit();
                $skipped++;
                continue;
            }
            if (!$appointment || !bookili_notification_is_current($appointment + $email, bookili_now())) {
                $pdo->prepare(
                    "UPDATE notification_outbox SET status = 'cancelled', locked_at = NULL
                     WHERE id = :id AND status = 'sending'"
                )->execute(['id' => $email['id']]);
                $pdo->commit();
                $skipped++;
                continue;
            }

            if (in_array($email['kind'], ['confirmation', 'rescheduled'], true)) {
                $appointment['services'] = bookili_appointment_services($pdo, (int) $appointment['id']);
                $email['calendar_attachment'] = bookili_appointment_calendar_event($appointment);
            } elseif (in_array($email['kind'], ['review_invitation', 'review_rejected'], true)) {
                $email['message_body'] .= "\n\nMon avis : " . bookili_mail_base_url() . '/espace-client?avis=' . $appointment['id'];
            }
            bookili_send_email($email, $sender);
            $pdo->prepare(
                "UPDATE notification_outbox SET status = 'sent', sent_at = :sent_at, locked_at = NULL, last_error = NULL
                 WHERE id = :id AND status = 'sending'"
            )->execute(['sent_at' => bookili_now()->format('Y-m-d H:i:s'), 'id' => $email['id']]);
            $pdo->commit();
            $sent++;
        } catch (Throwable $mailError) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            error_log('BOOKILI notification ' . $email['id'] . ' delivery failed: ' . $mailError->getMessage());
            $attempt = (int) $email['attempts'];
            $status = $attempt >= 5 ? 'failed' : 'retry';
            $retryAt = bookili_mail_retry_at($now, $attempt);
            $pdo->prepare(
                'UPDATE notification_outbox
                 SET status = :status, send_after = :send_after, locked_at = NULL, last_error = :last_error
                 WHERE id = :id AND status = \'sending\' AND attempts = :attempts AND locked_at = :locked_at'
            )->execute([
                'status' => $status,
                'send_after' => $retryAt,
                'last_error' => 'Échec de préparation ou d’envoi de l’e-mail (tentative ' . $attempt . '/5).',
                'id' => $email['id'],
                'attempts' => $attempt,
                'locked_at' => $lockedAt,
            ]);
            if ($status === 'retry') $retried++;
        }
    }

    fwrite(STDOUT, "BOOKILI : {$sent} envoyé(s), {$retried} en attente de reprise, {$skipped} obsolète(s).\n");
    $alerts = bookili_send_waitlist_alerts($pdo, $sender);
    if ($alerts) fwrite(STDOUT, "Liste d’attente : {$alerts} alerte(s) envoyée(s).\n");
    exit(0);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    error_log('BOOKILI notification worker failed: ' . $error->getMessage());
    fwrite(STDERR, "BOOKILI : le traitement des e-mails a échoué. Vérifiez le journal PHP.\n");
    exit(1);
}
