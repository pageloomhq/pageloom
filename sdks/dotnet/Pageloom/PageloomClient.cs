using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace Pageloom;

/// <summary>A PDF answer: its bytes, the file name the server gave and the render warnings.</summary>
public sealed record Pdf(byte[] Bytes, string? FileName, JsonArray Warnings);

/// <summary>
/// The Pageloom API client: the same calls, retries and errors as the TypeScript SDK. Inputs are
/// the API's JSON bodies (<see cref="JsonObject"/>); answers are JSON nodes.
/// </summary>
/// <example>
/// <code>
/// var pageloom = new PageloomClient(apiKey, workspaceId, "https://api.example.com");
/// var pdf = await pageloom.Templates.GenerateAsync(templateId, new JsonObject { ["environment"] = "production", ["data"] = data });
/// </code>
/// </example>
public sealed class PageloomClient
{
    private static readonly HashSet<int> RetryStatus = [429, 502, 503, 504];

    private readonly string _apiKey;
    private readonly string _workspaceId;
    private readonly int _maxRetries;
    private readonly HttpClient _http;

    /// <summary>The API address, without a trailing slash.</summary>
    public string BaseUrl { get; }
    /// <summary>Templates: create, publish, validate, generate, import and export.</summary>
    public TemplatesApi Templates { get; }
    /// <summary>HTML to PDF.</summary>
    public HtmlApi Html { get; }
    /// <summary>Bulk jobs.</summary>
    public JobsApi Jobs { get; }
    /// <summary>Pictures and PDFs.</summary>
    public AssetsApi Assets { get; }
    /// <summary>The credit balance.</summary>
    public CreditsApi Credits { get; }

    /// <summary>Makes a client. Pass your own <paramref name="http"/> to share connections.</summary>
    public PageloomClient(string apiKey, string workspaceId, string baseUrl, int maxRetries = 2, HttpClient? http = null)
    {
        if (string.IsNullOrEmpty(apiKey)) throw new ArgumentException("Pageloom: apiKey is required", nameof(apiKey));
        if (string.IsNullOrEmpty(workspaceId)) throw new ArgumentException("Pageloom: workspaceId is required", nameof(workspaceId));
        if (string.IsNullOrEmpty(baseUrl)) throw new ArgumentException("Pageloom: baseUrl is required", nameof(baseUrl));
        _apiKey = apiKey;
        _workspaceId = workspaceId;
        _maxRetries = maxRetries;
        _http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
        BaseUrl = baseUrl.TrimEnd('/');
        Templates = new TemplatesApi(this);
        Html = new HtmlApi(this);
        Jobs = new JobsApi(this);
        Assets = new AssetsApi(this);
        Credits = new CreditsApi(this);
    }

    internal static string Enc(object value) => Uri.EscapeDataString(Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) ?? "");

    /// <summary><c>/v1/workspaces/&lt;id&gt;</c> + <paramref name="path"/>.</summary>
    public string WorkspacePath(string path) => $"/v1/workspaces/{Enc(_workspaceId)}{path}";

    /// <summary>A 2xx answer.</summary>
    public sealed record Answer(int Status, HttpResponseHeaders Headers, HttpContentHeaders ContentHeaders, byte[] Body);

    /// <summary>Sends a request and returns the answer when it is 2xx; throws <see cref="PageloomException"/> otherwise.</summary>
    public async Task<Answer> SendAsync(
        HttpMethod method,
        string path,
        JsonNode? json = null,
        IDictionary<string, object?>? query = null,
        Func<HttpContent>? form = null,
        string? idempotencyKey = null,
        CancellationToken cancel = default)
    {
        var url = new StringBuilder(BaseUrl).Append(path);
        if (query is not null)
        {
            var sep = '?';
            foreach (var (name, value) in query)
            {
                if (value is null) continue;
                url.Append(sep).Append(Enc(name)).Append('=').Append(Enc(value is bool b ? (b ? "true" : "false") : value));
                sep = '&';
            }
        }
        var key = method == HttpMethod.Post ? idempotencyKey ?? Guid.NewGuid().ToString() : null;
        // A POST retries safely under its Idempotency-Key; PUT and PATCH carry revisions.
        var retries = method == HttpMethod.Put || method == HttpMethod.Patch ? 0 : _maxRetries;
        var text = json?.ToJsonString();
        for (var attempt = 0; ; attempt++)
        {
            using var request = new HttpRequestMessage(method, url.ToString());
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            if (key is not null) request.Headers.Add("Idempotency-Key", key);
            if (text is not null) request.Content = new StringContent(text, Encoding.UTF8, "application/json");
            else if (form is not null) request.Content = form();
            HttpResponseMessage response;
            try
            {
                response = await _http.SendAsync(request, cancel).ConfigureAwait(false);
            }
            catch (Exception failure) when (failure is HttpRequestException or TaskCanceledException && !cancel.IsCancellationRequested)
            {
                if (attempt >= retries)
                    throw new PageloomConnectionException($"{method} {path} failed: {failure.Message}", failure);
                await Task.Delay(Backoff(attempt, null), cancel).ConfigureAwait(false);
                continue;
            }
            using (response)
            {
                var body = await response.Content.ReadAsByteArrayAsync(cancel).ConfigureAwait(false);
                var status = (int)response.StatusCode;
                if (status is >= 200 and < 300) return new Answer(status, response.Headers, response.Content.Headers, body);
                JsonNode? parsed = null;
                try { parsed = JsonNode.Parse(body); } catch (System.Text.Json.JsonException) { }
                var busy = parsed?["code"] is JsonValue code && code.TryGetValue(out string? c) && c == "IDEMPOTENCY_IN_PROGRESS";
                if ((RetryStatus.Contains(status) || busy) && attempt < retries)
                {
                    await Task.Delay(Backoff(attempt, response.Headers.RetryAfter?.Delta), cancel).ConfigureAwait(false);
                    continue;
                }
                var requestId = response.Headers.TryGetValues("x-request-id", out var ids) ? ids.FirstOrDefault() : null;
                throw new PageloomException(status, parsed ?? JsonValue.Create(Encoding.UTF8.GetString(body)), requestId);
            }
        }
    }

    /// <summary>Sends a request and parses the JSON answer (null for 204).</summary>
    public async Task<JsonNode?> CallAsync(HttpMethod method, string path, JsonNode? json = null, IDictionary<string, object?>? query = null, CancellationToken cancel = default)
    {
        var answer = await SendAsync(method, path, json, query, null, null, cancel).ConfigureAwait(false);
        return answer.Status == 204 || answer.Body.Length == 0 ? null : JsonNode.Parse(answer.Body);
    }

    /// <summary>Every page of a list that pages with X-Next-Cursor, as one JSON array.</summary>
    public async Task<JsonNode> CallAllAsync(string path, IDictionary<string, object?>? query = null, CancellationToken cancel = default)
    {
        var all = new JsonArray();
        string? cursor = null;
        do
        {
            var page = new Dictionary<string, object?>(query ?? new Dictionary<string, object?>());
            if (cursor is not null) page["cursor"] = cursor;
            var answer = await SendAsync(HttpMethod.Get, path, null, page, null, null, cancel).ConfigureAwait(false);
            if (JsonNode.Parse(answer.Body) is JsonArray items)
            {
                foreach (var item in items.ToList()) all.Add(item?.DeepClone());
            }
            cursor = answer.Headers.TryGetValues("x-next-cursor", out var values) ? values.FirstOrDefault() : null;
        } while (!string.IsNullOrEmpty(cursor));
        return all;
    }

    internal async Task<JsonNode> CallNodeAsync(HttpMethod method, string path, JsonNode? json = null, IDictionary<string, object?>? query = null, CancellationToken cancel = default) =>
        await CallAsync(method, path, json, query, cancel).ConfigureAwait(false) ?? throw new PageloomConnectionException($"{method} {path} answered nothing");

    internal static Pdf ToPdf(Answer answer)
    {
        var fileName = answer.ContentHeaders.ContentDisposition?.FileName?.Trim('"');
        var warnings = new JsonArray();
        if (answer.Headers.TryGetValues("x-pageloom-warnings", out var values))
        {
            try
            {
                if (JsonNode.Parse(Uri.UnescapeDataString(values.First())) is JsonArray list) warnings = list;
            }
            catch (System.Text.Json.JsonException) { }
        }
        return new Pdf(answer.Body, fileName, warnings);
    }

    internal HttpClient Http => _http;

    private static TimeSpan Backoff(int attempt, TimeSpan? retryAfter)
    {
        if (retryAfter is { } wait && wait >= TimeSpan.Zero) return wait < TimeSpan.FromSeconds(60) ? wait : TimeSpan.FromSeconds(60);
        var baseMs = Math.Min(8000, 500 * Math.Pow(2, attempt));
        return TimeSpan.FromMilliseconds(baseMs / 2 + Random.Shared.NextDouble() * (baseMs / 2));
    }
}

/// <summary>Template calls.</summary>
public sealed class TemplatesApi(PageloomClient client)
{
    private string P(string id, string rest = "") => client.WorkspacePath($"/templates/{PageloomClient.Enc(id)}{rest}");

    /// <summary>The workspace's templates, newest first.</summary>
    public Task<JsonNode> ListAsync(CancellationToken cancel = default) => client.CallAllAsync(client.WorkspacePath("/templates"), cancel: cancel);
    /// <summary>One template with its draft.</summary>
    public Task<JsonNode> GetAsync(string templateId, CancellationToken cancel = default) => client.CallNodeAsync(HttpMethod.Get, P(templateId), cancel: cancel);

    /// <summary>A new template from template JSON, or a blank one when <paramref name="template"/> is null.</summary>
    public Task<JsonNode> CreateAsync(string name, JsonNode? template = null, CancellationToken cancel = default)
    {
        var body = new JsonObject { ["name"] = name };
        if (template is not null) body["template"] = template;
        return client.CallNodeAsync(HttpMethod.Post, client.WorkspacePath("/templates"), body, cancel: cancel);
    }

    /// <summary>Saves the draft if nobody else saved since <paramref name="revision"/>.</summary>
    public Task<JsonNode> SaveDraftAsync(string templateId, JsonNode template, int revision, CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Put, P(templateId, "/draft"), new JsonObject { ["template"] = template, ["revision"] = revision }, cancel: cancel);

    /// <summary>Makes a new immutable version from the draft.</summary>
    public Task<JsonNode> PublishAsync(string templateId, bool acceptBreaking = false, CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Post, P(templateId, "/publish"), acceptBreaking ? new JsonObject { ["acceptBreaking"] = true } : null, cancel: cancel);

    /// <summary>Points an environment at a version.</summary>
    public Task<JsonNode> DeployAsync(string templateId, string environment, int version, CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Put, P(templateId, $"/environments/{PageloomClient.Enc(environment)}"), new JsonObject { ["version"] = version }, cancel: cancel);

    /// <summary>Checks data free of charge: <c>data</c>, and <c>version</c> or <c>environment</c>; <c>layout: true</c> also counts pages.</summary>
    public Task<JsonNode> ValidateAsync(string templateId, JsonObject input, CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Post, P(templateId, "/validate"), input, cancel: cancel);

    /// <summary>One PDF now. Data problems throw <see cref="PageloomException"/> with code DATA_INVALID.</summary>
    public async Task<Pdf> GenerateAsync(string templateId, JsonObject input, string? idempotencyKey = null, CancellationToken cancel = default) =>
        PageloomClient.ToPdf(await client.SendAsync(HttpMethod.Post, P(templateId, "/generate"), input, null, null, idempotencyKey, cancel).ConfigureAwait(false));

    /// <summary>A new template from pdfme, HTML, a fillable PDF or a bundle (<c>name</c>, <c>format</c>, ...).</summary>
    public Task<JsonNode> ImportAsync(JsonObject input, CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Post, client.WorkspacePath("/templates/import"), input, cancel: cancel);

    /// <summary>The template (the draft when <paramref name="version"/> is null) as a zip bundle with its files.</summary>
    public async Task<byte[]> ExportAsync(string templateId, int? version = null, CancellationToken cancel = default) =>
        (await client.SendAsync(HttpMethod.Get, P(templateId, "/export"), null, new Dictionary<string, object?> { ["version"] = version }, null, null, cancel).ConfigureAwait(false)).Body;

    /// <summary>A new template from a bundle <see cref="ExportAsync"/> made.</summary>
    public Task<JsonNode> ImportBundleAsync(string name, byte[] bundle, CancellationToken cancel = default) =>
        ImportAsync(new JsonObject { ["name"] = name, ["format"] = "bundle", ["source"] = Convert.ToBase64String(bundle) }, cancel);
}

/// <summary>HTML calls.</summary>
public sealed class HtmlApi(PageloomClient client)
{
    /// <summary>HTML to PDF: <c>document</c> ({html, css, page, ...}), <c>data</c>, <c>fileName</c>, <c>pdf</c>.</summary>
    public async Task<Pdf> RenderAsync(JsonObject input, CancellationToken cancel = default) =>
        PageloomClient.ToPdf(await client.SendAsync(HttpMethod.Post, client.WorkspacePath("/html/render"), input, cancel: cancel).ConfigureAwait(false));
}

/// <summary>Bulk job calls.</summary>
public sealed class JobsApi(PageloomClient client)
{
    /// <summary>A job: <c>templateId</c>, <c>records</c>, <c>output</c> (zip by default), <c>version</c> or <c>environment</c>, ...</summary>
    public Task<JsonNode> CreateAsync(JsonObject input, CancellationToken cancel = default)
    {
        if (!input.ContainsKey("output")) input["output"] = "zip";
        return client.CallNodeAsync(HttpMethod.Post, client.WorkspacePath("/jobs"), input, cancel: cancel);
    }

    /// <summary>One job.</summary>
    public Task<JsonNode> GetAsync(string jobId, CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Get, client.WorkspacePath($"/jobs/{PageloomClient.Enc(jobId)}"), cancel: cancel);

    /// <summary>Asks again until the job has succeeded or failed.</summary>
    public async Task<JsonNode> WaitAsync(string jobId, TimeSpan? interval = null, TimeSpan? timeout = null, CancellationToken cancel = default)
    {
        var until = DateTime.UtcNow + (timeout ?? TimeSpan.FromMinutes(10));
        var every = interval ?? TimeSpan.FromSeconds(1);
        while (true)
        {
            var job = await GetAsync(jobId, cancel).ConfigureAwait(false);
            var status = (string?)job["status"];
            if (status is "succeeded" or "failed") return job;
            if (DateTime.UtcNow + every > until) throw new PageloomConnectionException($"job {jobId} is still {status}");
            await Task.Delay(every, cancel).ConfigureAwait(false);
            every = TimeSpan.FromMilliseconds(Math.Min(5000, every.TotalMilliseconds * 1.5));
        }
    }

    /// <summary>The finished file of a job that succeeded.</summary>
    public async Task<byte[]> DownloadAsync(JsonNode job, CancellationToken cancel = default)
    {
        var fresh = await GetAsync((string)job["id"]!, cancel).ConfigureAwait(false);
        if (fresh["url"] is not JsonValue url || !url.TryGetValue(out string? link))
            throw new PageloomException(409, new JsonObject { ["code"] = "JOB_NOT_READY", ["message"] = $"job is {(string?)fresh["status"]}" }, null);
        using var response = await client.Http.GetAsync(new Uri(new Uri(client.BaseUrl + "/"), link), cancel).ConfigureAwait(false);
        if (response.StatusCode != HttpStatusCode.OK) throw new PageloomException((int)response.StatusCode, null, null);
        return await response.Content.ReadAsByteArrayAsync(cancel).ConfigureAwait(false);
    }
}

/// <summary>Asset calls.</summary>
public sealed class AssetsApi(PageloomClient client)
{
    /// <summary>Uploads an image or a PDF for backgrounds.</summary>
    public async Task<JsonNode> UploadAsync(byte[] bytes, string name, CancellationToken cancel = default)
    {
        HttpContent Form()
        {
            var form = new MultipartFormDataContent();
            form.Add(new StringContent(name), "name");
            form.Add(new ByteArrayContent(bytes), "file", name);
            return form;
        }
        var answer = await client.SendAsync(HttpMethod.Post, client.WorkspacePath("/assets"), null, null, Form, null, cancel).ConfigureAwait(false);
        return JsonNode.Parse(answer.Body)!;
    }

    /// <summary>One page of assets.</summary>
    public Task<JsonNode> ListAsync(CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Get, client.WorkspacePath("/assets"), cancel: cancel);

    /// <summary>Deletes an asset no published version uses.</summary>
    public Task DeleteAsync(string assetId, CancellationToken cancel = default) =>
        client.CallAsync(HttpMethod.Delete, client.WorkspacePath($"/assets/{PageloomClient.Enc(assetId)}"), cancel: cancel);
}

/// <summary>Credit calls.</summary>
public sealed class CreditsApi(PageloomClient client)
{
    /// <summary>The balance and plan.</summary>
    public Task<JsonNode> GetAsync(CancellationToken cancel = default) =>
        client.CallNodeAsync(HttpMethod.Get, client.WorkspacePath("/credits"), cancel: cancel);
}
