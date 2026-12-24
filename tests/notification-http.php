<?php
declare(strict_types=1);

// Run after professional-agenda.py, only against the same disposable installation.
if (getenv('BOOKILI_DISPOSABLE_TEST') !== '1' || !getenv('BOOKILI_TEST_URL')) {
    throw new RuntimeException('An explicitly disposable test installation and BOOKILI_TEST_URL are required.');
}
require_once __DIR__ . '/../public/api/booking.php';

function verify(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

function prepareRequest(CurlHandle $curl, string $path, ?array $body, string $csrf): void
{
    curl_setopt_array($curl, [
        CURLOPT_URL => rtrim(getenv('BOOKILI_TEST_URL'), '/') . '/api/' . $path,
        CURLOPT_HTTPGET => true, CURLOPT_HTTPHEADER => [],
    ]);
    if ($body !== null) {
        curl_setopt_array($curl, [
            CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode($body, JSON_THROW_ON_ERROR),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-CSRF-Token: ' . $csrf],
        ]);
    }
}

function request(CurlHandle $curl, string $path, ?array $body = null, string $csrf = ''): array
{
    prepareRequest($curl, $path, $body, $csrf);
    $result = curl_exec($curl);
    if ($result === false) throw new RuntimeException(curl_error($curl));
    return [curl_getinfo($curl, CURLINFO_RESPONSE_CODE), json_decode($result, true, 512, JSON_THROW_ON_ERROR)];
}

function session(PDO $pdo, string $role): array
{
    $statement = $pdo->prepare('SELECT email FROM accounts WHERE role = ? AND status = ? ORDER BY id LIMIT 1');
    $statement->execute([$role, 'active']);
    $email = $statement->fetchColumn();
    if (!$email) throw new RuntimeException('Test account is missing: ' . $role);
    $curl = curl_init();
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEFILE => '', CURLOPT_TIMEOUT => 15]);
    [$status, $csrf] = request($curl, 'csrf.php');
    verify($status === 200, 'Could not obtain a CSRF token.');
    [$status, $account] = request($curl, 'login.php', [
        'email' => $email, 'password' => 'Mot-de-passe-test-123',
    ], $csrf['csrfToken']);
    verify($status === 200, 'Could not log in as ' . $role);
    return [$curl, $account['csrfToken']];
}

function runWorker(): void
{
    $process = proc_open(
        [PHP_BINARY, '-d', 'sendmail_path=' . __DIR__ . '/fake-sendmail.sh', __DIR__ . '/../public/api/send-notifications.php'],
        [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes
    );
    if (!is_resource($process)) throw new RuntimeException('Cannot start the notification worker.');
    fclose($pipes[0]);
    stream_get_contents($pipes[1]);
    $error = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    verify(proc_close($process) === 0, 'Notification worker failed: ' . $error);
}
