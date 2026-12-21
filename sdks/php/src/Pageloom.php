<?php

declare(strict_types=1);

namespace Pageloom;

/**
 * The Pageloom API client: the same calls, retries and errors as the TypeScript SDK.
 *
 *     $pageloom = new Pageloom($apiKey, $workspaceId, 'https://api.example.com');
 *     $pdf = $pageloom->templates->generate($templateId, ['number' => 'A-1'], environment: 'production');
 */
final class Pageloom
{
    private const RETRY_STATUS = [429, 502, 503, 504];

    public readonly Templates $templates;
    public readonly Html $html;
    public readonly Jobs $jobs;
    public readonly Assets $assets;
    public readonly Credits $credits;
    public readonly string $baseUrl;

    public function __construct(
        private readonly string $apiKey,
        private readonly string $workspaceId,
        string $baseUrl,
        private readonly int $maxRetries = 2,
        public readonly int $timeoutSeconds = 120,
    ) {
        if ($apiKey === '' || $workspaceId === '' || $baseUrl === '') {
            throw new \InvalidArgumentException('Pageloom: apiKey, workspaceId and baseUrl are required');
        }
        $this->baseUrl = rtrim($baseUrl, '/');
        $this->templates = new Templates($this);
        $this->html = new Html($this);
        $this->jobs = new Jobs($this);
        $this->assets = new Assets($this);
        $this->credits = new Credits($this);
    }

    public function workspacePath(string $path): string
    {
        return '/v1/workspaces/' . rawurlencode($this->workspaceId) . $path;
    }

    /**
     * Sends a request and returns [status, headers, body] when it is 2xx; throws PageloomError otherwise.
     *
     * @param array<string, mixed> $query
     * @param array{0: string, 1: string}|null $form multipart body and its content type
     * @return array{0: int, 1: array<string, string>, 2: string}
     */
    public function send(
        string $method,
        string $path,
        mixed $json = null,
        array $query = [],
        ?array $form = null,
        ?string $idempotencyKey = null,
    ): array {
        $url = $this->baseUrl . $path;
        $query = array_filter($query, static fn ($v) => $v !== null);
        if ($query !== []) {
            $url .= '?' . http_build_query(array_map(
                static fn ($v) => is_bool($v) ? ($v ? 'true' : 'false') : (string) $v,
                $query,
            ));
        }
        $headers = ['Authorization: Bearer ' . $this->apiKey, 'Accept: application/json'];
        $body = null;
        if ($json !== null) {
            $headers[] = 'Content-Type: application/json';
            $body = json_encode($json, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        } elseif ($form !== null) {
            [$body, $type] = $form;
            $headers[] = 'Content-Type: ' . $type;
        }
        if ($method === 'POST') {
            $headers[] = 'Idempotency-Key: ' . ($idempotencyKey ?? self::uuid());
        }
        // A POST retries safely under its Idempotency-Key; PUT and PATCH carry revisions.
        $retries = in_array($method, ['PUT', 'PATCH'], true) ? 0 : $this->maxRetries;
        for ($attempt = 0; ; $attempt++) {
            $answerHeaders = [];
            $curl = curl_init($url);
            curl_setopt_array($curl, [
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => $this->timeoutSeconds,
                CURLOPT_HEADERFUNCTION => static function ($_, string $line) use (&$answerHeaders): int {
                    $colon = strpos($line, ':');
                    if ($colon !== false) {
                        $answerHeaders[strtolower(trim(substr($line, 0, $colon)))] = trim(substr($line, $colon + 1));
                    }
                    return strlen($line);
                },
            ]);
            if ($body !== null) {
                curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
            }
            $text = curl_exec($curl);
            $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
            $failure = curl_error($curl);
            curl_close($curl);
            if ($text === false || $status === 0) {
                if ($attempt >= $retries) {
                    throw new PageloomConnectionError("{$method} {$path} failed: {$failure}");
                }
                usleep(self::backoff($attempt, null));
                continue;
            }
            if ($status >= 200 && $status < 300) {
                return [$status, $answerHeaders, (string) $text];
            }
            $parsed = json_decode((string) $text, true);
            $parsed = json_last_error() === JSON_ERROR_NONE ? $parsed : $text;
            $busy = is_array($parsed) && ($parsed['code'] ?? null) === 'IDEMPOTENCY_IN_PROGRESS';
            if ((in_array($status, self::RETRY_STATUS, true) || $busy) && $attempt < $retries) {
                usleep(self::backoff($attempt, $answerHeaders['retry-after'] ?? null));
                continue;
            }
            throw new PageloomError($status, $parsed, $answerHeaders['x-request-id'] ?? null);
        }
    }

    /**
     * Sends a request and decodes the JSON answer (null for 204).
     *
     * @param array<string, mixed> $query
     * @param array{0: string, 1: string}|null $form
     */
    public function call(string $method, string $path, mixed $json = null, array $query = [], ?array $form = null): mixed
    {
        [$status, , $body] = $this->send($method, $path, $json, $query, $form);
        return $status === 204 || $body === '' ? null : json_decode($body, true, 512, JSON_THROW_ON_ERROR);
    }

    /**
     * Every page of a list that pages with X-Next-Cursor, as one list.
     *
     * @param array<string, mixed> $query
     * @return list<mixed>
     */
    public function callAll(string $path, array $query = []): array
    {
        $out = [];
        $cursor = null;
        do {
            [, $headers, $body] = $this->send('GET', $path, null, [...$query, 'cursor' => $cursor]);
            foreach (json_decode($body, true, 512, JSON_THROW_ON_ERROR) as $item) {
                $out[] = $item;
            }
            $cursor = $headers['x-next-cursor'] ?? null;
        } while ($cursor !== null && $cursor !== '');
        return $out;
    }

    /** @param array{0: int, 1: array<string, string>, 2: string} $answer */
    public function pdf(array $answer): Pdf
    {
        [, $headers, $body] = $answer;
        $fileName = null;
        if (preg_match('/filename="([^"]*)"/', $headers['content-disposition'] ?? '', $match) === 1) {
            $fileName = $match[1];
        }
        $warnings = json_decode(rawurldecode($headers['x-pageloom-warnings'] ?? '[]'), true);
        return new Pdf($body, $fileName, is_array($warnings) ? $warnings : []);
    }

    private static function backoff(int $attempt, ?string $retryAfter): int
    {
        if ($retryAfter !== null && is_numeric($retryAfter) && (float) $retryAfter >= 0) {
            return (int) (min((float) $retryAfter, 60.0) * 1_000_000);
        }
        $base = min(8.0, 0.5 * (2 ** $attempt));
        return (int) (($base / 2 + mt_rand() / mt_getrandmax() * $base / 2) * 1_000_000);
    }

    private static function uuid(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }
}

/** A PDF answer: its bytes, the file name the server gave and the render warnings. */
final class Pdf
{
    /** @param list<array<string, mixed>> $warnings */
    public function __construct(
        public readonly string $bytes,
        public readonly ?string $fileName,
        public readonly array $warnings,
    ) {
    }
}

abstract class Part
{
    public function __construct(protected readonly Pageloom $client)
    {
    }

    protected function path(string $path): string
    {
        return $this->client->workspacePath($path);
    }

    /** @return array<string, mixed> */
    protected static function pin(?int $version, ?string $environment): array
    {
        if ($version !== null && $environment !== null) {
            throw new \InvalidArgumentException('give version or environment, not both');
        }
        return array_filter(['version' => $version, 'environment' => $environment], static fn ($v) => $v !== null);
    }
}

final class Templates extends Part
{
    public function list(?string $q = null, ?string $folder = null, ?string $tag = null): array
    {
        return $this->client->callAll($this->path('/templates'), ['q' => $q, 'folder' => $folder, 'tag' => $tag]);
    }

    public function get(string $templateId): array
    {
        return $this->client->call('GET', $this->path('/templates/' . rawurlencode($templateId)));
    }

    public function create(string $name, mixed $template = null, ?string $starter = null): array
    {
        $body = array_filter(['name' => $name, 'template' => $template, 'starter' => $starter], static fn ($v) => $v !== null);
        return $this->client->call('POST', $this->path('/templates'), $body);
    }

    public function saveDraft(string $templateId, mixed $template, int $revision): array
    {
        return $this->client->call('PUT', $this->path('/templates/' . rawurlencode($templateId) . '/draft'), [
            'template' => $template,
            'revision' => $revision,
        ]);
    }

    public function publish(string $templateId, bool $acceptBreaking = false): array
    {
        return $this->client->call(
            'POST',
            $this->path('/templates/' . rawurlencode($templateId) . '/publish'),
            $acceptBreaking ? ['acceptBreaking' => true] : null,
        );
    }

    public function deploy(string $templateId, string $environment, int $version): array
    {
        return $this->client->call(
            'PUT',
            $this->path('/templates/' . rawurlencode($templateId) . '/environments/' . rawurlencode($environment)),
            ['version' => $version],
        );
    }

    public function validate(string $templateId, mixed $data, ?int $version = null, ?string $environment = null, bool $layout = false): array
    {
        $body = ['data' => $data] + self::pin($version, $environment) + ($layout ? ['layout' => true] : []);
        return $this->client->call('POST', $this->path('/templates/' . rawurlencode($templateId) . '/validate'), $body);
    }

    /** One PDF now. Data problems throw PageloomError with code DATA_INVALID and details['errors']. */
    public function generate(
        string $templateId,
        mixed $data,
        ?int $version = null,
        ?string $environment = null,
        ?string $fileName = null,
        ?array $pdf = null,
        ?string $language = null,
        ?string $idempotencyKey = null,
    ): Pdf {
        $body = ['data' => $data] + self::pin($version, $environment)
            + array_filter(['fileName' => $fileName, 'pdf' => $pdf, 'language' => $language], static fn ($v) => $v !== null);
        return $this->client->pdf($this->client->send(
            'POST',
            $this->path('/templates/' . rawurlencode($templateId) . '/generate'),
            $body,
            idempotencyKey: $idempotencyKey,
        ));
    }

    /** A new template from pdfme, HTML, a fillable PDF or a bundle; `report` lists what was approximated. */
    public function import(string $name, string $format, mixed $source = null, ?string $assetId = null): array
    {
        $body = array_filter(
            ['name' => $name, 'format' => $format, 'source' => $source, 'assetId' => $assetId],
            static fn ($v) => $v !== null,
        );
        return $this->client->call('POST', $this->path('/templates/import'), $body);
    }

    /** The template (the draft, or a published version) as a zip bundle with its files. */
    public function export(string $templateId, ?int $version = null): string
    {
        return $this->client->send('GET', $this->path('/templates/' . rawurlencode($templateId) . '/export'), query: ['version' => $version])[2];
    }

    public function importBundle(string $name, string $bundle): array
    {
        return $this->import($name, 'bundle', base64_encode($bundle));
    }
}

final class Html extends Part
{
    /** HTML to PDF with the native renderer; `{{}}` placeholders are filled from `data`. */
    public function render(string|array $document, mixed $data = null, ?string $fileName = null, ?array $pdf = null): Pdf
    {
        $body = ['document' => is_string($document) ? ['html' => $document] : $document]
            + array_filter(['data' => $data, 'fileName' => $fileName, 'pdf' => $pdf], static fn ($v) => $v !== null);
        return $this->client->pdf($this->client->send('POST', $this->path('/html/render'), $body));
    }
}

final class Jobs extends Part
{
    public function create(
        string $templateId,
        array $records,
        string $output = 'zip',
        ?int $version = null,
        ?string $environment = null,
        ?string $nameField = null,
        ?string $fileName = null,
    ): array {
        $body = ['templateId' => $templateId, 'records' => $records, 'output' => $output] + self::pin($version, $environment)
            + array_filter(['nameField' => $nameField, 'fileName' => $fileName], static fn ($v) => $v !== null);
        return $this->client->call('POST', $this->path('/jobs'), $body);
    }

    public function get(string $jobId): array
    {
        return $this->client->call('GET', $this->path('/jobs/' . rawurlencode($jobId)));
    }

    /** Asks again until the job has succeeded or failed. */
    public function wait(string $jobId, float $intervalSeconds = 1.0, float $timeoutSeconds = 600.0): array
    {
        $until = microtime(true) + $timeoutSeconds;
        for (;;) {
            $job = $this->get($jobId);
            if ($job['status'] === 'succeeded' || $job['status'] === 'failed') {
                return $job;
            }
            if (microtime(true) + $intervalSeconds > $until) {
                throw new PageloomConnectionError("job {$jobId} is still {$job['status']}");
            }
            usleep((int) ($intervalSeconds * 1_000_000));
            $intervalSeconds = min(5.0, $intervalSeconds * 1.5);
        }
    }

    /** The finished file of a job that succeeded. */
    public function download(array|string $job): string
    {
        $fresh = $this->get(is_string($job) ? $job : $job['id']);
        if (empty($fresh['url'])) {
            throw new PageloomError(409, ['code' => 'JOB_NOT_READY', 'message' => "job is {$fresh['status']}"], null);
        }
        $url = str_starts_with($fresh['url'], 'http') ? $fresh['url'] : $this->client->baseUrl . $fresh['url'];
        $curl = curl_init($url);
        curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $this->client->timeoutSeconds]);
        $body = curl_exec($curl);
        $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        curl_close($curl);
        if ($body === false || $status !== 200) {
            throw new PageloomError($status, (string) $body, null);
        }
        return (string) $body;
    }
}

final class Assets extends Part
{
    /** Uploads an image or a PDF for backgrounds. */
    public function upload(string $bytes, string $name): array
    {
        $boundary = 'pageloom-' . bin2hex(random_bytes(12));
        $safe = str_replace(['"', "\r", "\n"], '', $name);
        $body = "--{$boundary}\r\nContent-Disposition: form-data; name=\"name\"\r\n\r\n{$name}\r\n"
            . "--{$boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{$safe}\"\r\n"
            . "Content-Type: application/octet-stream\r\n\r\n{$bytes}\r\n--{$boundary}--\r\n";
        return $this->client->call('POST', $this->path('/assets'), form: [$body, "multipart/form-data; boundary={$boundary}"]);
    }

    public function list(?string $q = null, ?string $before = null, ?int $limit = null): array
    {
        return $this->client->call('GET', $this->path('/assets'), query: ['q' => $q, 'before' => $before, 'limit' => $limit]);
    }

    public function delete(string $assetId): void
    {
        $this->client->call('DELETE', $this->path('/assets/' . rawurlencode($assetId)));
    }
}

final class Credits extends Part
{
    public function get(): array
    {
        return $this->client->call('GET', $this->path('/credits'));
    }
}
