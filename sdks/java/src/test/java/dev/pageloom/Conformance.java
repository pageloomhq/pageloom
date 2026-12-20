package dev.pageloom;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** The shared SDK scenario (sdks/README.md) against a running api; prints `ok <step>` lines. */
public final class Conformance {
  private static void check(boolean condition, String step) {
    if (!condition) {
      System.err.println("FAIL " + step);
      System.exit(1);
    }
    System.out.println("ok " + step);
  }

  private static boolean startsWith(byte[] bytes, String prefix) {
    byte[] p = prefix.getBytes(StandardCharsets.US_ASCII);
    return bytes.length >= p.length && Arrays.equals(Arrays.copyOf(bytes, p.length), p);
  }

  public static void main(String[] args) {
    Map<String, String> env = System.getenv();
    Pageloom client =
        new Pageloom(env.get("PAGELOOM_API_KEY"), env.get("PAGELOOM_WORKSPACE_ID"), env.get("PAGELOOM_BASE_URL"));
    Map<String, Object> template = client.templates.create("Java SDK", Json.parse(env.get("PAGELOOM_TEMPLATE")));
    check("Java SDK".equals(template.get("name")), "create");
    String id = (String) template.get("id");
    check(Long.valueOf(1).equals(client.templates.publish(id).get("number")), "publish");
    Map<String, Object> data = Map.of("number", "A-1");
    Map<String, Object> checked =
        client.templates.validate(id, Map.of("data", data, "version", 1, "layout", true));
    check(Boolean.TRUE.equals(checked.get("ok")) && Long.valueOf(1).equals(checked.get("pages")), "validate");
    Pdf pdf = client.templates.generate(id, Map.of("data", data, "version", 1, "fileName", "a1.pdf"));
    check(startsWith(pdf.bytes(), "%PDF-") && "a1.pdf".equals(pdf.fileName()), "generate");
    Pdf html =
        client.html.render(Map.of("document", Map.of("html", "<h1>{{title}}</h1>"), "data", Map.of("title", "Hi")));
    check(startsWith(html.bytes(), "%PDF-"), "html");
    Map<String, Object> job =
        client.jobs.create(
            Map.of(
                "templateId", id,
                "version", 1,
                "records", List.of(Map.of("number", "1"), Map.of("number", "2")),
                "nameField", "number"));
    Map<String, Object> done =
        client.jobs.waitFor((String) job.get("id"), Duration.ofMillis(100), Duration.ofSeconds(60));
    check("succeeded".equals(done.get("status")) && startsWith(client.jobs.download(done), "PK"), "job");
    Map<String, Object> copy = client.templates.importBundle("Java copy", client.templates.export(id, 1));
    check("Java copy".equals(copy.get("name")), "bundle");
    check(client.credits.get().get("balance") instanceof Long, "credits");
    try {
      client.templates.get("nope");
      check(false, "error");
    } catch (PageloomError error) {
      check(error.status == 404 && error.requestId != null && !error.code.isEmpty(), "error");
    }
    long now = Long.parseLong(env.get("WEBHOOK_NOW"));
    Map<String, Object> event =
        Webhooks.verify(
            env.get("WEBHOOK_BODY"), env.get("WEBHOOK_HEADER"), List.of("whsec_old", env.get("WEBHOOK_SECRET")), 300, now);
    check("template.published".equals(event.get("type")), "webhook");
    try {
      Webhooks.verify(
          env.get("WEBHOOK_BODY") + " ", env.get("WEBHOOK_HEADER"), List.of(env.get("WEBHOOK_SECRET")), 300, now);
      check(false, "webhook-tampered");
    } catch (WebhookSignatureError expected) {
      check(true, "webhook-tampered");
    }
  }
}
