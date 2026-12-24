<?php
declare(strict_types=1);

require_once __DIR__ . '/notification-http.php';
require_once __DIR__ . '/../public/api/review-notifications.php';

$pdo = bookili_database();
[$client, $clientToken] = session($pdo, 'client');
[$salon, $salonToken] = session($pdo, 'professional');
[$admin, $adminToken] = session($pdo, 'super_admin');
$guest = curl_init();
curl_setopt_array($guest, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]);
$api = 'appointment-reviews.php';
$first = $pdo->query('SELECT * FROM appointments ORDER BY id LIMIT 1')->fetch();
$id = (int) $first['id'];
$salonId = (int) $first['salon_id'];
$multi = $pdo->query("SELECT * FROM appointments WHERE service_name = 'Coupe + Soin' AND status = 'confirmed' ORDER BY id LIMIT 1")->fetch();
verify($first['booking_source'] === 'online' && $multi['booking_source'] === 'salon'
    && $first['notification_version'] > 1 && $multi['notification_version'] > 1, 'Rescheduling changed the booking source.');
$mine = "$api?view=mine&appointmentId=";
$public = "$api?view=public&salonId=$salonId";
$summary = static fn() => request($guest, "salons.php?id=$salonId")[1]['reviewSummary'];
$list = static function (CurlHandle $actor, string $path): array {
    [$status, $result] = request($actor, $path);
    verify($status === 200, "Could not read $path: " . ($result['error'] ?? $status));
    return $result;
};
$now = bookili_now();
$yesterday = $now->modify('-1 day');
$date = $yesterday->format('Y-m-d');
$mailbox = tempnam(sys_get_temp_dir(), 'bookili-reviews-');
if ($mailbox === false) throw new RuntimeException('Cannot create a test mailbox.');
putenv('BOOKILI_TEST_MAILBOX=' . $mailbox);
putenv('BOOKILI_TEST_MAIL_FAIL=0');
try {
    verify(request($guest, $mine . $id)[0] === 401 && request($guest, $public)[0] === 404, 'Private review or unpublished salon exposed.');
    verify(request($client, $mine . $id)[0] === 404, 'Future appointment eligible.');
    verify(request($client, "$api?view=pending")[0] === 403 && request($salon, "$api?view=escalated")[0] === 403, 'Wrong moderation role.');
    $pdo->exec("UPDATE salons SET is_public = 1 WHERE id = $salonId");
    $pdo->exec("UPDATE notification_outbox SET send_after = '9999-12-31 23:59:59'");
    $pdo->exec("UPDATE appointments SET starts_at = '$date 10:00', ends_at = '$date 11:15'
                WHERE id IN ($id, {$multi['id']}) OR status = 'cancelled'");
    verify(request($client, $mine . $multi['id'])[0] === 404, 'In-salon booking eligible.');
    $history = $list($client, 'appointments.php?filter=past')['appointments'];
    verify(count(array_column($history, 'review')) === 1, 'Client history eligibility is incorrect.');
    bookili_process_review_deadlines($pdo, $yesterday->setTime(19, 59));
    verify(!$pdo->query("SELECT 1 FROM notification_outbox WHERE kind = 'review_invitation'")->fetchColumn(), 'Early invitation.');
    bookili_process_review_deadlines($pdo, $yesterday->setTime(20, 0));
    runWorker();
    runWorker();
    $mail = file_get_contents($mailbox);
    verify(substr_count($mail, '--- BOOKILI TEST MESSAGE ---') === 1 && str_contains($mail, "/espace-client?avis=$id")
        && !str_contains($mail, 'text/calendar'), 'Expected a single invitation, without a calendar.');
    $pdo->exec("UPDATE appointments SET starts_at = starts_at - INTERVAL 8 DAY, ends_at = ends_at - INTERVAL 8 DAY WHERE id = $id");
    verify($list($client, $mine . $id)['review']['canEdit'], 'The seven days must start at actual dispatch, not the visit.');

    $ratings = ['welcome' => 5, 'cleanliness' => 4, 'atmosphere' => 3, 'quality' => 4];
    $submit = ['action' => 'submit', 'appointmentId' => $id, 'expectedVersion' => 0, 'ratings' => $ratings, 'comment' => 'Très bien'];
    verify(request($client, $api, $submit)[0] === 403, 'Missing CSRF token accepted.');
    verify(request($salon, $api, $submit, $salonToken)[0] === 403, 'Professional posted a client review.');
    foreach ([0, 6, '5', true, 3.5] as $invalid) {
        $bad = ['ratings' => ['welcome' => $invalid] + $ratings] + $submit;
        verify(request($client, $api, $bad, $clientToken)[0] === 422, 'Invalid rating accepted.');
    }
    verify(request($client, $api, ['ratings' => array_slice($ratings, 0, 3)] + $submit, $clientToken)[0] === 422, 'Incomplete ratings accepted.');
    verify(request($client, $api, ['comment' => "texte\x01"] + $submit, $clientToken)[0] === 422, 'Invalid character accepted.');
    verify(request($client, $api, ['comment' => str_repeat('é', 1001)] + $submit, $clientToken)[0] === 422, 'Oversize review accepted.');
    verify(request($client, $api, $submit, $clientToken)[0] === 201 && request($client, $api, $submit, $clientToken)[0] === 409, 'Duplicate review.');
    verify($summary() === null && !$list($guest, $public)['entries'], 'Pending review leaked.');
    $queue = $list($salon, "$api?view=pending");
    verify($queue['pendingCount'] === 1 && $queue['entries'][0]['score'] === 4, 'Incorrect moderation queue.');
    $decision = ['action' => 'approve', 'appointmentId' => $id, 'expectedVersion' => 1];
    verify(request($admin, $api, $decision, $adminToken)[0] === 409, 'Early admin decision.');
    $edit = ['expectedVersion' => 1, 'comment' => '  Merci • شكراً  '] + $submit;
    verify(request($client, $api, $edit, $clientToken)[0] === 200, 'Pending review edit failed.');
    verify($list($salon, 'professional-salon.php')['reviewAlert'] === ['pendingCount' => 1, 'editedCount' => 1], 'Review edit did not trigger the salon alert.');
    verify(request($client, $api, ['expectedVersion' => 2] + $edit, $clientToken)[0] === 422, 'Identical edit restarted moderation.');
    verify(request($salon, $api, $decision, $salonToken)[0] === 409, 'Stale approval after client edit.');
    $decision['expectedVersion'] = 2;
    verify(request($salon, $api, $decision, $salonToken)[0] === 200, 'Approval failed.');
    verify(request($client, $api, ['expectedVersion' => 3] + $edit, $clientToken)[0] === 409, 'Published review was editable.');
    $reply = ['action' => 'reply', 'appointmentId' => $id, 'expectedVersion' => 3, 'reply' => 'Au plaisir !'];
    verify(request($salon, $api, $reply, $salonToken)[0] === 200 && request($salon, $api, $reply, $salonToken)[0] === 409, 'Reply conflict.');
    $reply['expectedVersion']++;
    $reply['reply'] = 'Merci pour votre visite.';
    verify(request($salon, $api, $reply, $salonToken)[0] === 200, 'Reply edit failed.');
    $visible = $list($guest, $public)['entries'][0];
    verify($visible['comment'] === trim($edit['comment']) && $visible['reply'] === $reply['reply']
        && !array_diff(array_keys($visible), ['score', 'ratings', 'comment', 'reply', 'date']), 'Public review content or anonymity incorrect.');
    verify($list($guest, 'salons.php')['salons'][0]['reviewSummary'] === $summary(), 'Directory rating disagrees with salon.');

    $copy = static function (string $status = 'confirmed') use ($pdo, $multi, $date, $first): int {
        $pdo->prepare(
            "INSERT INTO appointments (salon_id, client_id, service_id, staff_id, service_name, price_dzd, starts_at, ends_at, status, booking_source)
             SELECT salon_id, client_id, service_id, ?, service_name, price_dzd, ?, ?, ?, 'online' FROM appointments WHERE id = ?"
        )->execute([$first['staff_id'], "$date 12:00", "$date 13:15", $status, $multi['id']]);
        $new = (int) $pdo->lastInsertId();
        $pdo->prepare('INSERT INTO appointment_services SELECT ?, position, service_id, service_name, duration_minutes, price_dzd
                       FROM appointment_services WHERE appointment_id = ?')->execute([$new, $multi['id']]);
        return $new;
    };
    $absent = $copy('no_show');
    verify(request($client, $api, ['appointmentId' => $absent] + $submit, $clientToken)[0] === 404, 'Absent client posted.');
    $legacy = $copy();
    $pdo->exec("UPDATE appointments SET booking_source = NULL WHERE id = $legacy");
    verify(request($client, $mine . $legacy)[0] === 404, 'Unknown booking source treated as online.');
    $expired = $copy();
    $pdo->exec("UPDATE appointments SET starts_at = starts_at - INTERVAL 7 DAY, ends_at = ends_at - INTERVAL 7 DAY WHERE id = $expired");
    verify(request($client, $api, ['appointmentId' => $expired] + $submit, $clientToken)[0] === 404, 'Expired submission accepted.');
    $refused = $copy();
    $low = ['appointmentId' => $refused, 'ratings' => array_fill_keys(array_keys($ratings), 2)] + $submit;
    verify(request($client, $api, $low, $clientToken)[0] === 201, 'Combined service review missing.');
    $reject = ['action' => 'reject', 'appointmentId' => $refused, 'expectedVersion' => 1];
    verify(request($salon, $api, $reject, $salonToken)[0] === 422, 'No reason accepted.');
    verify(request($salon, $api, ['reason' => 'rating'] + $reject, $salonToken)[0] === 422, 'Unsupported reason accepted.');
    verify(request($salon, $api, ['reason' => 'spam'] + $reject, $salonToken)[0] === 200, 'Rejection failed.');
    runWorker();
    verify($list($client, $mine . $refused)['review']['reason'] === 'Spam' && str_contains(file_get_contents($mailbox), 'Motif : Spam.')
        && substr_count(file_get_contents($mailbox), '--- BOOKILI TEST MESSAGE ---') === 2, 'Refusal notification or exclusion of absences failed.');
    $period = '&from=' . $now->modify('-2 days')->format('Y-m-d') . '&to=' . bookili_now()->format('Y-m-d');
    $stats = "$api?view=statistics$period";
    verify($list($salon, $stats)['staff'][0]['total'] === 1 && $summary()['total'] === 1, 'Rejected review included by default.');
    $report = $list($salon, "$stats&includeRejected=1");
    $staff = $report['staff'][0];
    verify($staff['total'] === 2 && $staff['score'] === 3 && $staff['minimum'] === 2
        && $staff['maximum'] === 4 && $staff['welcome'] === 3.5
        && array_column($report['services'], 'total') === [2, 1], 'Combined review counted incorrectly.');
    verify(!$list($salon, "$api?view=statistics&from=$date&to=$date")['staff'], 'Period must use submission date.');
    verify(request($salon, "$stats&includeRejected=yes")[0] === 422, 'Invalid report filter accepted.');

    $plain = $copy();
    putenv('BOOKILI_TEST_MAIL_FAIL=1');
    runWorker();
    putenv('BOOKILI_TEST_MAIL_FAIL=0');
    $problems = $list($admin, 'admin-notifications.php')['problems'];
    verify(count($problems) === 1 && $problems[0]['kind'] === 'review_invitation' && !$problems[0]['obsolete']
        && !array_intersect(['recipient', 'client_email', 'message_body'], array_keys($problems[0])), 'Invitation retry reporting or privacy error.');
    $text = $copy();
    foreach ([$plain => '   ', $text => 'À examiner'] as $target => $comment) {
        verify(request($client, $api, ['appointmentId' => $target, 'comment' => $comment] + $submit, $clientToken)[0] === 201, 'Submit failed.');
    }
    verify($list($admin, 'admin-notifications.php')['problems'][0]['obsolete'], 'Invitation not marked obsolete after submission.');
    $pdo->exec("UPDATE notification_outbox SET send_after = '2000-01-01' WHERE status = 'retry'");
    runWorker();
    verify($pdo->query("SELECT status FROM notification_outbox WHERE appointment_id = $plain AND kind = 'review_invitation'")->fetchColumn() === 'cancelled',
        'Invitation retried after review.');
    verify($list($salon, "$api?view=count")['pendingCount'] === 2 && !$list($admin, "$api?view=escalated")['entries'], 'Seven-day window not respected.');
    $deadline = bookili_now();
    $pdo->prepare("UPDATE appointment_reviews SET submitted_at = ? WHERE status = 'pending'")
        ->execute([$deadline->modify('-7 days')->format('Y-m-d H:i:s')]);
    bookili_process_review_deadlines($pdo, $deadline->modify('-1 second'));
    verify($summary()['total'] === 1, 'Rating published too early.');
    bookili_process_review_deadlines($pdo, $deadline);
    $escalated = $list($admin, "$api?view=escalated")['entries'];
    verify(count($escalated) === 1 && $escalated[0]['appointmentId'] === $text && !isset($escalated[0]['clientName']), 'Text not routed to super-admin.');
    verify($summary()['total'] === 2 && $list($client, $mine . $plain)['review']['status'] === 'approved', 'Only a rating without text may auto-publish.');
    verify(!$list($client, $mine . $text)['review']['canEdit'], 'Client can edit a transferred review.');
    $unicode = $copy();
    verify(request($client, $api, ['appointmentId' => $unicode, 'comment' => "\u{200B}"] + $submit, $clientToken)[0] === 201, 'Unicode submission failed.');
    $queue = $list($salon, "$api?view=pending");
    verify($queue['pendingCount'] === 1 && $queue['entries'][0]['appointmentId'] === $unicode, 'Actionable review hidden behind overdue items.');
    $late = ['action' => 'approve', 'appointmentId' => $text, 'expectedVersion' => 1];
    verify(request($salon, $api, $late, $salonToken)[0] === 409, 'Salon overrode an escalation.');
    verify(request($admin, $api, ['reply' => 'Réponse'] + $late, $adminToken)[0] === 403, 'Admin impersonated the salon.');
    verify(request($admin, $api, $late, $adminToken)[0] === 200 && $summary()['total'] === 3, 'Escalated approval failed.');
    $pdo->exec("UPDATE appointment_reviews SET submitted_at = submitted_at - INTERVAL 7 DAY WHERE appointment_id = $unicode");
    runWorker();
    verify(array_column($list($admin, "$api?view=escalated")['entries'], 'appointmentId') === [$unicode], 'Invisible nonempty text bypassed moderation.');
    $pdo->exec("UPDATE appointments SET status = 'no_show' WHERE id = $text");
    verify($summary()['total'] === 2 && count($list($guest, $public)['entries']) === 2, 'Attendance correction did not hide review.');

    // Hold the visit while both requests arrive, then allow only one writer to act on revision 1.
    $race = $copy();
    verify(request($client, $api, ['appointmentId' => $race] + $submit, $clientToken)[0] === 201, 'Concurrent review setup failed.');
    $pdo->beginTransaction();
    $pdo->query("SELECT id FROM appointments WHERE id = $race FOR UPDATE")->fetchColumn();
    prepareRequest($client, $api, ['appointmentId' => $race] + $edit, $clientToken);
    prepareRequest($salon, $api, ['appointmentId' => $race, 'expectedVersion' => 1] + $decision, $salonToken);
    $requests = curl_multi_init();
    curl_multi_add_handle($requests, $client);
    curl_multi_add_handle($requests, $salon);
    $release = microtime(true) + 0.3;
    do {
        verify(curl_multi_exec($requests, $running) === CURLM_OK, 'Concurrent review requests failed.');
        if ($running) curl_multi_select($requests, 0.05);
    } while ($running && microtime(true) < $release);
    verify($running === 2, 'The review writers did not wait for the visit.');
    $pdo->commit();
    do {
        verify(curl_multi_exec($requests, $running) === CURLM_OK, 'Concurrent review requests failed.');
        if ($running) curl_multi_select($requests, 1);
    } while ($running);
    $statuses = [];
    foreach ([$client, $salon] as $actor) {
        $statuses[] = curl_getinfo($actor, CURLINFO_RESPONSE_CODE);
        curl_multi_remove_handle($requests, $actor);
    }
    $current = $list($client, $mine . $race)['review'];
    verify($current['version'] === 2
        && (($statuses === [200, 409] && $current['status'] === 'pending' && $current['comment'] === trim($edit['comment']))
         || ($statuses === [409, 200] && $current['status'] === 'approved' && $current['comment'] === $submit['comment'])),
        'Concurrent approval and edit must agree on the published text.');
    $pdo->exec("UPDATE accounts SET status = 'suspended' WHERE id = {$first['client_id']}");
    verify($summary() === null && !$list($guest, $public)['entries'], 'Reviews of an inactive account are visible.');
    echo "Reviews passed: online bookings, invitations, deadlines, revisions, moderation, replies, privacy and statistics.\n";
} finally {
    if ($pdo->inTransaction()) $pdo->rollBack();
    unlink($mailbox);
    putenv('BOOKILI_TEST_MAILBOX');
    putenv('BOOKILI_TEST_MAIL_FAIL');
}
