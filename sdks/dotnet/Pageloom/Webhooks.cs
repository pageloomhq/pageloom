using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace Pageloom;

/// <summary>Checks Pageloom webhook signatures (<c>pageloom-signature: t=&lt;unix&gt;,v1=&lt;hmac&gt;</c>).</summary>
public static class Webhooks
{
    /// <summary>
    /// Checks the header against the raw body and the endpoint's secrets (<c>whsec_...</c>) and
    /// returns the parsed event. Pass the body exactly as it arrived. While a secret is being
    /// rotated, pass both secrets.
    /// </summary>
    public static JsonNode Verify(
        string body,
        string? header,
        IEnumerable<string> secrets,
        long toleranceSeconds = 300,
        long? now = null)
    {
        if (string.IsNullOrEmpty(header)) throw new WebhookSignatureException("no pageloom-signature header");
        long? timestamp = null;
        var signatures = new List<string>();
        foreach (var part in header.Split(','))
        {
            var pair = part.Trim().Split('=', 2);
            if (pair.Length != 2) continue;
            if (pair[0] == "t") timestamp = long.TryParse(pair[1], out var t) ? t : null;
            else if (pair[0] == "v1" && pair[1].Length > 0) signatures.Add(pair[1]);
        }
        if (timestamp is null || signatures.Count == 0)
            throw new WebhookSignatureException("malformed pageloom-signature header");
        var current = now ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (Math.Abs(current - timestamp.Value) > toleranceSeconds)
            throw new WebhookSignatureException("signature too old");
        var signed = Encoding.UTF8.GetBytes($"{timestamp}.{body}");
        foreach (var secret in secrets)
        {
            var expected = Encoding.ASCII.GetBytes(
                Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), signed)).ToLowerInvariant());
            foreach (var signature in signatures)
            {
                if (CryptographicOperations.FixedTimeEquals(expected, Encoding.ASCII.GetBytes(signature)))
                    return JsonNode.Parse(body) ?? throw new WebhookSignatureException("empty body");
            }
        }
        throw new WebhookSignatureException("signature does not match");
    }
}
