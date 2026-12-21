package dev.pageloom;

import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

/**
 * The Pageloom API client: the same calls, retries and errors as the TypeScript SDK. Inputs are the
 * API's JSON bodies as maps ({@code Map.of("data", data, "version", 1)}); answers are maps.
 *
 * <pre>{@code
 * Pageloom pageloom = new Pageloom(apiKey, workspaceId, "https://api.example.com");
 * Pdf pdf = pageloom.templates.generate(templateId, Map.of("environment", "production", "data", data));
 * }</pre>
 */
public final class Pageloom {
  private static final Set<Integer> RETRY_STATUS = Set.of(429, 502, 503, 504);

  public final Templates templates = new Templates();
  public final Html html = new Html();
  public final Jobs jobs = new Jobs();
  public final Assets assets = new Assets();
  public final Credits credits = new Credits();

  private final String apiKey;
  private final String workspaceId;
  private final String baseUrl;
  private final int maxRetries;
  private final Duration timeout;
  private final HttpClient http;

  public Pageloom(String apiKey, String workspaceId, String baseUrl) {
    this(apiKey, workspaceId, baseUrl, 2, Duration.ofSeconds(120));
  }

  public Pageloom(String apiKey, String workspaceId, String baseUrl, int maxRetries, Duration timeout) {
    if (apiKey == null || apiKey.isEmpty()) throw new IllegalArgumentException("Pageloom: apiKey is required");
    if (workspaceId == null || workspaceId.isEmpty()) {
      throw new IllegalArgumentException("Pageloom: workspaceId is required");
    }
    if (baseUrl == null || baseUrl.isEmpty()) throw new IllegalArgumentException("Pageloom: baseUrl is required");
    this.apiKey = apiKey;
    this.workspaceId = workspaceId;
    this.baseUrl = baseUrl.replaceAll("/+$", "");
    this.maxRetries = maxRetries;
    this.timeout = timeout;
    this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(30)).build();
  }

  private static String enc(Object value) {
    return URLEncoder.encode(String.valueOf(value), StandardCharsets.UTF_8).replace("+", "%20");
  }

  public String workspacePath(String path) {
    return "/v1/workspaces/" + enc(workspaceId) + path;
  }

  /** A 2xx answer: status, headers (lower-case names) and body. */
  public record Answer(int status, Map<String, String> headers, byte[] body) {}

  /** Sends a request and returns the answer when it is 2xx; throws PageloomError otherwise. */
  public Answer send(
      String method, String path, Object json, Map<String, Object> query, byte[] form, String formType,
      String idempotencyKey) {
    StringBuilder url = new StringBuilder(baseUrl).append(path);
    if (query != null) {
      String sep = "?";
      for (Map.Entry<String, Object> entry : query.entrySet()) {
        if (entry.getValue() == null) continue;
        url.append(sep).append(enc(entry.getKey())).append('=').append(enc(entry.getValue()));
        sep = "&";
      }
    }
    HttpRequest.Builder request =
        HttpRequest.newBuilder(URI.create(url.toString()))
            .timeout(timeout)
            .header("authorization", "Bearer " + apiKey)
            .header("accept", "application/json");
    HttpRequest.BodyPublisher body = HttpRequest.BodyPublishers.noBody();
    if (json != null) {
      request.header("content-type", "application/json");
      body = HttpRequest.BodyPublishers.ofString(Json.stringify(json), StandardCharsets.UTF_8);
    } else if (form != null) {
      request.header("content-type", formType);
      body = HttpRequest.BodyPublishers.ofByteArray(form);
    }
    if (method.equals("POST")) {
      request.header("idempotency-key", idempotencyKey != null ? idempotencyKey : UUID.randomUUID().toString());
    }
    request.method(method, body);
    // A POST retries safely under its Idempotency-Key; PUT and PATCH carry revisions.
    int retries = method.equals("PUT") || method.equals("PATCH") ? 0 : maxRetries;
    HttpRequest built = request.build();
    for (int attempt = 0; ; attempt++) {
      HttpResponse<byte[]> response;
      try {
        response = http.send(built, HttpResponse.BodyHandlers.ofByteArray());
      } catch (IOException failure) {
        if (attempt >= retries) {
          throw new PageloomConnectionError(method + " " + path + " failed: " + failure.getMessage(), failure);
        }
        sleep(backoff(attempt, null));
        continue;
      } catch (InterruptedException stop) {
        Thread.currentThread().interrupt();
        throw new PageloomConnectionError(method + " " + path + " was interrupted", stop);
      }
      Map<String, String> headers = new LinkedHashMap<>();
      response.headers().map().forEach((name, values) -> headers.put(name.toLowerCase(), values.get(0)));
      int status = response.statusCode();
      if (status >= 200 && status < 300) return new Answer(status, headers, response.body());
      String text = new String(response.body(), StandardCharsets.UTF_8);
      Object parsed;
      try {
        parsed = Json.parse(text);
      } catch (IllegalArgumentException notJson) {
        parsed = text;
      }
      boolean busy =
          parsed instanceof Map && "IDEMPOTENCY_IN_PROGRESS".equals(((Map<?, ?>) parsed).get("code"));
      if ((RETRY_STATUS.contains(status) || busy) && attempt < retries) {
        sleep(backoff(attempt, headers.get("retry-after")));
        continue;
      }
      throw new PageloomError(status, parsed, headers.get("x-request-id"));
    }
  }

  /** Sends a request and parses the JSON answer (null for 204). */
  @SuppressWarnings("unchecked")
  public <T> T call(String method, String path, Object json, Map<String, Object> query) {
    Answer answer = send(method, path, json, query, null, null, null);
    if (answer.status() == 204 || answer.body().length == 0) return null;
    return (T) Json.parse(new String(answer.body(), StandardCharsets.UTF_8));
  }

  private <T> T call(String method, String path, Object json) {
    return call(method, path, json, null);
  }

  /** Every page of a list that pages with X-Next-Cursor, as one list. */
  @SuppressWarnings("unchecked")
  public <T> List<T> callAll(String path, Map<String, Object> query) {
    List<T> out = new ArrayList<>();
    String cursor = null;
    do {
      Map<String, Object> page = new LinkedHashMap<>();
      if (query != null) page.putAll(query);
      if (cursor != null) page.put("cursor", cursor);
      Answer answer = send("GET", path, null, page, null, null, null);
      out.addAll((List<T>) Json.parse(new String(answer.body(), StandardCharsets.UTF_8)));
      cursor = answer.headers().get("x-next-cursor");
    } while (cursor != null && !cursor.isEmpty());
    return out;
  }

  private static Pdf pdf(Answer answer) {
    String disposition = answer.headers().getOrDefault("content-disposition", "");
    String fileName = null;
    int start = disposition.indexOf("filename=\"");
    if (start >= 0) {
      int end = disposition.indexOf('"', start + 10);
      if (end > 0) fileName = disposition.substring(start + 10, end);
    }
    List<Object> warnings = new ArrayList<>();
    String header = answer.headers().get("x-pageloom-warnings");
    if (header != null) {
      try {
        Object list = Json.parse(URLDecoder.decode(header, StandardCharsets.UTF_8));
        if (list instanceof List) warnings.addAll((List<?>) list);
      } catch (IllegalArgumentException ignored) {
        // Warnings are a convenience; a broken header is not an error.
      }
    }
    return new Pdf(answer.body(), fileName, warnings);
  }

  private static long backoff(int attempt, String retryAfter) {
    if (retryAfter != null) {
      try {
        double seconds = Double.parseDouble(retryAfter);
        if (seconds >= 0) return (long) (Math.min(seconds, 60) * 1000);
      } catch (NumberFormatException ignored) {
        // An HTTP date: use the backoff.
      }
    }
    double base = Math.min(8000, 500 * Math.pow(2, attempt));
    return (long) (base / 2 + ThreadLocalRandom.current().nextDouble() * (base / 2));
  }

  private static void sleep(long millis) {
    try {
      Thread.sleep(millis);
    } catch (InterruptedException stop) {
      Thread.currentThread().interrupt();
      throw new PageloomConnectionError("interrupted", stop);
    }
  }

  private static Map<String, Object> with(Map<String, Object> input, Object... pairs) {
    Map<String, Object> out = new LinkedHashMap<>(input == null ? Map.of() : input);
    for (int i = 0; i < pairs.length; i += 2) {
      if (pairs[i + 1] != null) out.put((String) pairs[i], pairs[i + 1]);
    }
    return out;
  }

  public final class Templates {
    private String path(String templateId, String rest) {
      return workspacePath("/templates/" + enc(templateId) + rest);
    }

    public List<Map<String, Object>> list() {
      return callAll(workspacePath("/templates"), null);
    }

    public Map<String, Object> get(String templateId) {
      return call("GET", path(templateId, ""), null);
    }

    /** A new template from template JSON (a map), or a blank one when {@code template} is null. */
    public Map<String, Object> create(String name, Object template) {
      return call("POST", workspacePath("/templates"), with(null, "name", name, "template", template));
    }

    public Map<String, Object> saveDraft(String templateId, Object template, int revision) {
      return call("PUT", path(templateId, "/draft"), Map.of("template", template, "revision", revision));
    }

    public Map<String, Object> publish(String templateId) {
      return call("POST", path(templateId, "/publish"), null);
    }

    public Map<String, Object> publish(String templateId, boolean acceptBreaking) {
      return call("POST", path(templateId, "/publish"), Map.of("acceptBreaking", acceptBreaking));
    }

    public Map<String, Object> deploy(String templateId, String environment, int version) {
      return call("PUT", path(templateId, "/environments/" + enc(environment)), Map.of("version", version));
    }

    /** {@code input}: data, and version or environment; {@code layout: true} also counts pages. */
    public Map<String, Object> validate(String templateId, Map<String, Object> input) {
      return call("POST", path(templateId, "/validate"), input);
    }

    /** One PDF now. Data problems throw PageloomError with code DATA_INVALID and details.errors. */
    public Pdf generate(String templateId, Map<String, Object> input) {
      return generate(templateId, input, null);
    }

    public Pdf generate(String templateId, Map<String, Object> input, String idempotencyKey) {
      return pdf(send("POST", path(templateId, "/generate"), input, null, null, null, idempotencyKey));
    }

    /** A new template from pdfme, HTML, a fillable PDF or a bundle ({@code name}, {@code format}, ...). */
    public Map<String, Object> importTemplate(Map<String, Object> input) {
      return call("POST", workspacePath("/templates/import"), input);
    }

    /** The template (the draft when {@code version} is null) as a zip bundle with its files. */
    public byte[] export(String templateId, Integer version) {
      Map<String, Object> query = new LinkedHashMap<>();
      query.put("version", version);
      return send("GET", path(templateId, "/export"), null, query, null, null, null).body();
    }

    public Map<String, Object> importBundle(String name, byte[] bundle) {
      return importTemplate(
          Map.of("name", name, "format", "bundle", "source", Base64.getEncoder().encodeToString(bundle)));
    }
  }

  public final class Html {
    /** {@code input}: document ({html, css, page, ...}), data, fileName, pdf. */
    public Pdf render(Map<String, Object> input) {
      return pdf(send("POST", workspacePath("/html/render"), input, null, null, null, null));
    }
  }

  public final class Jobs {
    /** {@code input}: templateId, records, output ("zip" or "merged"), version or environment, ... */
    public Map<String, Object> create(Map<String, Object> input) {
      return call("POST", workspacePath("/jobs"), with(input, "output", input.getOrDefault("output", "zip")));
    }

    public Map<String, Object> get(String jobId) {
      return call("GET", workspacePath("/jobs/" + enc(jobId)), null);
    }

    /** Asks again until the job has succeeded or failed. */
    public Map<String, Object> waitFor(String jobId, Duration interval, Duration timeout) {
      long until = System.nanoTime() + timeout.toNanos();
      long every = interval.toMillis();
      while (true) {
        Map<String, Object> job = get(jobId);
        Object status = job.get("status");
        if ("succeeded".equals(status) || "failed".equals(status)) return job;
        if (System.nanoTime() + every * 1_000_000 > until) {
          throw new PageloomConnectionError("job " + jobId + " is still " + status, null);
        }
        sleep(every);
        every = Math.min(5000, Math.round(every * 1.5));
      }
    }

    /** The finished file of a job that succeeded. */
    public byte[] download(Map<String, Object> job) {
      Map<String, Object> fresh = get((String) job.get("id"));
      Object url = fresh.get("url");
      if (!(url instanceof String)) {
        throw new PageloomError(
            409, Map.of("code", "JOB_NOT_READY", "message", "job is " + fresh.get("status")), null);
      }
      URI link = URI.create(baseUrl + "/").resolve((String) url);
      try {
        HttpResponse<byte[]> response =
            http.send(HttpRequest.newBuilder(link).timeout(timeout).build(), HttpResponse.BodyHandlers.ofByteArray());
        if (response.statusCode() != 200) {
          throw new PageloomError(response.statusCode(), new String(response.body(), StandardCharsets.UTF_8), null);
        }
        return response.body();
      } catch (IOException failure) {
        throw new PageloomConnectionError("download failed: " + failure.getMessage(), failure);
      } catch (InterruptedException stop) {
        Thread.currentThread().interrupt();
        throw new PageloomConnectionError("interrupted", stop);
      }
    }
  }

  public final class Assets {
    /** Uploads an image or a PDF for backgrounds. */
    public Map<String, Object> upload(byte[] bytes, String name) {
      String boundary = "pageloom-" + UUID.randomUUID();
      String safe = name.replace("\"", "").replace("\r", "").replace("\n", "");
      byte[] head =
          ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"name\"\r\n\r\n" + name + "\r\n"
                  + "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + safe
                  + "\"\r\nContent-Type: application/octet-stream\r\n\r\n")
              .getBytes(StandardCharsets.UTF_8);
      byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
      byte[] form = new byte[head.length + bytes.length + tail.length];
      System.arraycopy(head, 0, form, 0, head.length);
      System.arraycopy(bytes, 0, form, head.length, bytes.length);
      System.arraycopy(tail, 0, form, head.length + bytes.length, tail.length);
      Answer answer = send("POST", workspacePath("/assets"), null, null, form,
          "multipart/form-data; boundary=" + boundary, null);
      @SuppressWarnings("unchecked")
      Map<String, Object> asset = (Map<String, Object>) Json.parse(new String(answer.body(), StandardCharsets.UTF_8));
      return asset;
    }

    public Map<String, Object> list() {
      return call("GET", workspacePath("/assets"), null);
    }

    public void delete(String assetId) {
      call("DELETE", workspacePath("/assets/" + enc(assetId)), null);
    }
  }

  public final class Credits {
    public Map<String, Object> get() {
      return call("GET", workspacePath("/credits"), null);
    }
  }
}
