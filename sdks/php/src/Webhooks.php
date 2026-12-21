<?php

declare(strict_types=1);

namespace Pageloom;

final class Webhooks
{
    /**
     * Checks the `pageloom-signature` header against the raw body and the endpoint's secret
     * (`whsec_...`) and returns the parsed event. Pass the body exactly as it arrived. While a
     * secret is being rotated, pass both secrets.
     *
     * @param string|list<string> $secret
     * @return array<string, mixed>
     */
    public static function verify(
        string $body,
        ?string $header,
        string|array $secret,
        int $toleranceSeconds = 300,
        ?int $now = null,
    ): array {
        if ($header === null || $header === '') {
            throw new WebhookSignatureError('no pageloom-signature header');
        }
        $timestamp = null;
        $signatures = [];
        foreach (explode(',', $header) as $part) {
            [$key, $value] = array_pad(explode('=', trim($part), 2), 2, '');
            if ($key === 't' && preg_match('/^-?\d+$/', $value) === 1) {
                $timestamp = (int) $value;
            } elseif ($key === 'v1' && $value !== '') {
                $signatures[] = $value;
            }
        }
        if ($timestamp === null || $signatures === []) {
            throw new WebhookSignatureError('malformed pageloom-signature header');
        }
        if (abs(($now ?? time()) - $timestamp) > $toleranceSeconds) {
            throw new WebhookSignatureError('signature too old');
        }
        foreach (is_array($secret) ? $secret : [$secret] as $one) {
            $expected = hash_hmac('sha256', "{$timestamp}.{$body}", $one);
            foreach ($signatures as $signature) {
                if (hash_equals($expected, $signature)) {
                    return json_decode($body, true, 512, JSON_THROW_ON_ERROR);
                }
            }
        }
        throw new WebhookSignatureError('signature does not match');
    }
}
