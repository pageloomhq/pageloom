# pageloom/pageloom (PHP)

```php
$pageloom = new Pageloom\Pageloom('sk_test_...', $workspaceId, 'https://api.example.com');
$pdf = $pageloom->templates->generate($templateId, ['number' => 'A-1'], environment: 'production');
file_put_contents($pdf->fileName ?? 'out.pdf', $pdf->bytes);
```

Templates (`list`, `get`, `create`, `saveDraft`, `publish`, `deploy`, `validate`, `generate`,
`import`, `export`, `importBundle`), `html->render`, jobs (`create`, `get`, `wait`, `download`),
assets (`upload`, `list`, `delete`), `credits->get` and `Pageloom\Webhooks::verify`. PHP 8.1+ with
the curl and json extensions. See `../README.md`.
