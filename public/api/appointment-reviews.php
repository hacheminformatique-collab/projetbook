<?php
declare(strict_types=1);
require_once __DIR__ . '/review-functions.php';

function bookili_review_text(mixed $input): string
{
    if (!is_string($input) || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $input)
        || preg_match('/\A.{0,1000}\z/us', $input) !== 1) {
        bookili_json_response(422, ['error' => 'Saisissez un texte de 1 000 caractères maximum.']);
    }
    return preg_replace('/^\s+|\s+$/u', '', $input);
}

function bookili_review_conflict(PDO $pdo): never
{
    $pdo->rollBack();
    bookili_json_response(409, ['error' => 'L’avis ou le délai de modération a changé. Actualisez avant de continuer.']);
}

function bookili_begin_review_change(PDO $pdo, array $account, int $id): void
{
    [$scope, $params] = match ($account['role']) {
        'client' => [' AND client_id = ?', [$id, $account['id']]],
        'professional' => [' AND salon_id = ?', [$id, bookili_own_salon($pdo, (int) $account['id'])['id']]],
        'super_admin' => ['', [$id]],
    };
    // Serialize edits and decisions on the visit, even before a review exists. Joined locks can take the salon and visit in opposite orders.
    $pdo->beginTransaction();
    $lock = $pdo->prepare("SELECT id FROM appointments WHERE id = ?$scope FOR UPDATE");
    $lock->execute($params);
    if (!$lock->fetchColumn()) {
        $pdo->rollBack();
        bookili_json_response(404, ['error' => 'Rendez-vous introuvable.']);
    }
}

function bookili_submit_review(PDO $pdo, array $account, int $id, int $version, array $data): never
{
    $ratings = $data['ratings'] ?? null;
    if (!is_array($ratings) || count($ratings) !== 4) {
        bookili_json_response(422, ['error' => 'Notez les quatre critères.']);
    }
    $values = [];
    foreach (BOOKILI_REVIEW_CRITERIA as $criterion) {
        $score = $ratings[$criterion] ?? null;
        if (!is_int($score) || $score < 1 || $score > 5) {
            bookili_json_response(422, ['error' => 'Choisissez entre 1 et 5 étoiles pour chaque critère.']);
        }
        $values[] = $score;
    }
    $text = bookili_review_text($data['comment'] ?? '');
    bookili_begin_review_change($pdo, $account, $id);
    $review = bookili_client_reviews($pdo, (int) $account['id'], [$id])[$id] ?? null;
    if (!$review) {
        $pdo->rollBack();
        bookili_json_response(404, ['error' => 'Ce rendez-vous est introuvable ou le délai pour laisser un avis est dépassé.']);
    }
    if (!$review['canEdit'] || $review['version'] !== $version) bookili_review_conflict($pdo);
    $now = bookili_now()->format('Y-m-d H:i:s');
    if (!$version) {
        $pdo->prepare(
            'INSERT INTO appointment_reviews (welcome, cleanliness, atmosphere, quality, review_text, submitted_at, appointment_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        )->execute([...$values, $text, $now, $id]);
    } else {
        if (array_values($review['ratings']) === $values && $review['comment'] === $text) {
            $pdo->rollBack();
            bookili_json_response(422, ['error' => 'Aucune modification de votre avis.']);
        }
        $update = $pdo->prepare(
            "UPDATE appointment_reviews SET welcome = ?, cleanliness = ?, atmosphere = ?, quality = ?,
             review_text = ?, submitted_at = ?, revision = revision + 1
             WHERE appointment_id = ? AND status = 'pending' AND revision = ?"
        );
        $update->execute([...$values, $text, $now, $id, $version]);
        if ($update->rowCount() !== 1) bookili_review_conflict($pdo);
    }
    $pdo->commit();
    bookili_json_response($version ? 200 : 201, [
        'message' => 'Merci ! Votre avis est en attente de modération.',
        'review' => ['status' => 'pending', 'canEdit' => $review['deadline'] > $now],
    ]);
}

function bookili_moderate_review(PDO $pdo, array $account, int $id, int $version, array $data): never
{
    $actor = (int) $account['id'];
    $admin = $account['role'] === 'super_admin';
    $action = $data['action'];
    $reason = $data['reason'] ?? null;
    $reply = bookili_review_text($data['reply'] ?? '');
    if ($admin && ($reply !== '' || $action === 'reply')) {
        bookili_json_response(403, ['error' => 'Seul le salon peut répondre à un avis.']);
    }
    if ($action === 'reject') {
        if (!is_string($reason) || !isset(BOOKILI_REVIEW_REASONS[$reason]) || $reply !== '') {
            bookili_json_response(422, ['error' => 'Sélectionnez un des quatre motifs de refus, sans réponse publique.']);
        }
    } elseif ($reason !== null || ($action === 'reply' && $reply === '')) {
        bookili_json_response(422, ['error' => 'Vérifiez le motif de refus ou la réponse du salon.']);
    }
    bookili_begin_review_change($pdo, $account, $id);
    $statement = $pdo->prepare(
        'SELECT r.revision, r.status, r.review_text, DATE_ADD(r.submitted_at, INTERVAL 7 DAY) AS deadline,
                b.notification_version, a.email' . BOOKILI_REVIEW_FROM .
        'WHERE r.appointment_id = ? FOR UPDATE'
    );
    $statement->execute([$id]);
    $review = $statement->fetch();
    if (!$review) {
        $pdo->rollBack();
        bookili_json_response(404, ['error' => 'Avis introuvable.']);
    }
    $now = bookili_now()->format('Y-m-d H:i:s');
    if ((int) $review['revision'] !== $version) bookili_review_conflict($pdo);
    if ($action === 'reply') {
        if ($review['status'] !== 'approved') bookili_review_conflict($pdo);
        $pdo->prepare('UPDATE appointment_reviews SET salon_reply = ?, revision = revision + 1 WHERE appointment_id = ?')
            ->execute([$reply, $id]);
        $message = 'Votre réponse a été publiée.';
    } else {
        $overdue = $review['deadline'] <= $now;
        if ($review['status'] !== 'pending' || $overdue !== $admin || ($admin && $review['review_text'] === '')) {
            bookili_review_conflict($pdo);
        }
        $rejected = $action === 'reject';
        $pdo->prepare(
            'UPDATE appointment_reviews SET status = ?, rejection_reason = ?, salon_reply = ?, moderated_at = ?,
             moderated_by = ?, revision = revision + 1 WHERE appointment_id = ?'
        )->execute([$rejected ? 'rejected' : 'approved', $reason, $reply, $now, $actor, $id]);
        if ($rejected) {
            $pdo->prepare(
                "INSERT INTO notification_outbox (appointment_id, appointment_version, kind, recipient, subject, message_body, send_after)
                 VALUES (?, ?, 'review_rejected', ?, ?, ?, ?)"
            )->execute([$id, $review['notification_version'], $review['email'], 'Votre avis BOOKILI n’a pas été publié',
                "Votre avis n’a pas été publié.\nMotif : " . BOOKILI_REVIEW_REASONS[$reason] . '.', $now]);
        }
        $message = $rejected ? 'Avis refusé. Le motif sera envoyé au client par e-mail.' : 'Avis validé.';
    }
    $pdo->commit();
    bookili_json_response(200, ['message' => $message]);
}

$method = bookili_booking_method();
try {
    $pdo = bookili_database();
    if ($method === 'GET') {
        $view = $_GET['view'] ?? '';
        if ($view === 'public') {
            $salon = bookili_public_salon($pdo, bookili_id($_GET['salonId'] ?? null));
            bookili_json_response(200, bookili_review_list($pdo, $view, (int) $salon['id']));
        }
        if ($view === 'mine') {
            $account = bookili_require_role($pdo, ['client']);
            $id = bookili_id($_GET['appointmentId'] ?? null);
            $review = bookili_client_reviews($pdo, (int) $account['id'], [$id])[$id] ?? null;
            if (!$review) bookili_json_response(404, ['error' => 'Cet avis n’est pas disponible. Vérifiez le compte utilisé et le délai de dépôt.']);
            bookili_json_response(200, ['review' => $review]);
        }
        if ($view === 'escalated') {
            bookili_require_role($pdo, ['super_admin']);
            bookili_json_response(200, bookili_review_list($pdo, $view, null));
        }
        $account = bookili_require_role($pdo, ['professional']);
        $salonId = (int) bookili_own_salon($pdo, (int) $account['id'])['id'];
        $response = match ($view) {
            'count' => bookili_review_alert($pdo, $salonId),
            'pending', 'approved', 'rejected' => bookili_review_list($pdo, $view, $salonId),
            'statistics' => bookili_review_statistics($pdo, $salonId),
            default => bookili_json_response(422, ['error' => 'Rubrique d’avis invalide.']),
        };
        bookili_json_response(200, $response);
    }
    $data = bookili_read_json();
    $action = $data['action'] ?? null;
    $roles = match ($action) {
        'submit' => ['client'],
        'approve', 'reject' => ['professional', 'super_admin'],
        'reply' => ['professional'],
        default => bookili_json_response(422, ['error' => 'Action sur les avis invalide.']),
    };
    $account = bookili_require_role($pdo, $roles);
    $id = bookili_id($data['appointmentId'] ?? null);
    $version = $data['expectedVersion'] ?? null;
    if (!is_int($version) || $version < ($action === 'submit' ? 0 : 1)) {
        bookili_json_response(422, ['error' => 'Version de l’avis invalide. Actualisez la page.']);
    }
    bookili_rate_limit($pdo, 'reviews-' . $action, 120);
    if ($action === 'submit') bookili_submit_review($pdo, $account, $id, $version, $data);
    bookili_moderate_review($pdo, $account, $id, $version, $data);
} catch (Throwable $error) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    bookili_database_error($error);
}
