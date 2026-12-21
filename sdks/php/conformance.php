<?php

// The shared SDK scenario (sdks/README.md) against a running api; prints `ok <step>` lines.
declare(strict_types=1);

foreach (glob(__DIR__ . '/src/*.php') as $file) {
    require_once $file;
}

use Pageloom\Pageloom;
use Pageloom\PageloomError;
use Pageloom\WebhookSignatureError;
use Pageloom\Webhooks;

function check(bool $condition, string $step): void
{
    if (!$condition) {
        fwrite(STDERR, "FAIL {$step}\n");
        exit(1);
    }
    echo "ok {$step}\n";
}

$env = getenv();
$client = new Pageloom($env['PAGELOOM_API_KEY'], $env['PAGELOOM_WORKSPACE_ID'], $env['PAGELOOM_BASE_URL']);
$template = $client->templates->create('PHP SDK', json_decode($env['PAGELOOM_TEMPLATE'], true));
check($template['name'] === 'PHP SDK', 'create');
check($client->templates->publish($template['id'])['number'] === 1, 'publish');
$checked = $client->templates->validate($template['id'], ['number' => 'A-1'], version: 1, layout: true);
check($checked['ok'] === true && $checked['pages'] === 1, 'validate');
$pdf = $client->templates->generate($template['id'], ['number' => 'A-1'], version: 1, fileName: 'a1.pdf');
check(str_starts_with($pdf->bytes, '%PDF-') && $pdf->fileName === 'a1.pdf', 'generate');
$html = $client->html->render(['html' => '<h1>{{title}}</h1>'], ['title' => 'Hi']);
check(str_starts_with($html->bytes, '%PDF-'), 'html');
$job = $client->jobs->create($template['id'], [['number' => '1'], ['number' => '2']], version: 1, nameField: 'number');
$done = $client->jobs->wait($job['id'], 0.1, 60);
check($done['status'] === 'succeeded' && str_starts_with($client->jobs->download($done), 'PK'), 'job');
$copy = $client->templates->importBundle('PHP copy', $client->templates->export($template['id'], 1));
check($copy['name'] === 'PHP copy', 'bundle');
check(is_int($client->credits->get()['balance']), 'credits');
try {
    $client->templates->get('nope');
    check(false, 'error');
} catch (PageloomError $error) {
    check($error->status === 404 && $error->requestId !== null && $error->errorCode !== '', 'error');
}
$event = Webhooks::verify($env['WEBHOOK_BODY'], $env['WEBHOOK_HEADER'], ['whsec_old', $env['WEBHOOK_SECRET']], now: (int) $env['WEBHOOK_NOW']);
check($event['type'] === 'template.published', 'webhook');
try {
    Webhooks::verify($env['WEBHOOK_BODY'] . ' ', $env['WEBHOOK_HEADER'], $env['WEBHOOK_SECRET'], now: (int) $env['WEBHOOK_NOW']);
    check(false, 'webhook-tampered');
} catch (WebhookSignatureError) {
    check(true, 'webhook-tampered');
}
