<?php

declare(strict_types=1);

namespace Pageloom;

/**
 * An answer other than 2xx. `code` is stable (such as DATA_INVALID); messages may change.
 * Quote `requestId` when you contact support.
 */
final class PageloomError extends \RuntimeException
{
    public readonly int $status;
    public readonly string $errorCode;
    public readonly ?string $requestId;
    /** @var list<array<string, mixed>> Every validation problem, when the request was refused. */
    public readonly array $fields;
    /** @var array<string, mixed> More about the error, such as `errors` for DATA_INVALID. */
    public readonly array $details;
    public readonly mixed $body;

    public function __construct(int $status, mixed $body, ?string $requestId)
    {
        $b = is_array($body) ? $body : [];
        parent::__construct(is_string($b['message'] ?? null) ? $b['message'] : "HTTP {$status}");
        $this->status = $status;
        $this->errorCode = is_string($b['code'] ?? null) ? $b['code'] : "HTTP_{$status}";
        $this->requestId = is_string($b['requestId'] ?? null) ? $b['requestId'] : $requestId;
        $this->fields = is_array($b['fields'] ?? null) ? $b['fields'] : [];
        $this->details = is_array($b['details'] ?? null) ? $b['details'] : [];
        $this->body = $body;
    }
}
