using System.Text.Json.Nodes;

namespace Pageloom;

/// <summary>
/// An answer other than 2xx. <see cref="Code"/> is stable (such as DATA_INVALID); messages may
/// change. Quote <see cref="RequestId"/> when you contact support.
/// </summary>
public sealed class PageloomException : Exception
{
    /// <summary>The HTTP status.</summary>
    public int Status { get; }
    /// <summary>The stable error code.</summary>
    public string Code { get; }
    /// <summary>The request ID to quote to support.</summary>
    public string? RequestId { get; }
    /// <summary>Every validation problem, when the request itself was refused.</summary>
    public JsonArray Fields { get; }
    /// <summary>More about the error, such as <c>errors</c> for DATA_INVALID.</summary>
    public JsonObject Details { get; }
    /// <summary>The whole error body, or null when it was not JSON.</summary>
    public JsonNode? Body { get; }

    /// <summary>Makes the error from an answer's status, body and request ID.</summary>
    public PageloomException(int status, JsonNode? body, string? requestId)
        : base(body?["message"] is JsonValue m && m.TryGetValue(out string? text) ? text : $"HTTP {status}")
    {
        Status = status;
        Body = body;
        Code = body?["code"] is JsonValue c && c.TryGetValue(out string? code) ? code : $"HTTP_{status}";
        RequestId = body?["requestId"] is JsonValue r && r.TryGetValue(out string? id) ? id : requestId;
        Fields = body?["fields"] is JsonArray fields ? fields : new JsonArray();
        Details = body?["details"] is JsonObject details ? details : new JsonObject();
    }
}

/// <summary>The request never got an answer: network failure or timeout, after the retries.</summary>
public sealed class PageloomConnectionException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>The signature did not match, or is too old.</summary>
public sealed class WebhookSignatureException(string message) : Exception(message);
