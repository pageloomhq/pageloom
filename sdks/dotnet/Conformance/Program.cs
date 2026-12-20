// The shared SDK scenario (sdks/README.md) against a running api; prints `ok <step>` lines.
using System.Text;
using System.Text.Json.Nodes;
using Pageloom;

static void Check(bool condition, string step)
{
    if (!condition)
    {
        Console.Error.WriteLine($"FAIL {step}");
        Environment.Exit(1);
    }
    Console.WriteLine($"ok {step}");
}

static bool StartsWith(byte[] bytes, string prefix) =>
    bytes.Length >= prefix.Length && Encoding.ASCII.GetString(bytes, 0, prefix.Length) == prefix;

string Env(string name) => Environment.GetEnvironmentVariable(name) ?? throw new InvalidOperationException(name);

var client = new PageloomClient(Env("PAGELOOM_API_KEY"), Env("PAGELOOM_WORKSPACE_ID"), Env("PAGELOOM_BASE_URL"));
var template = await client.Templates.CreateAsync(".NET SDK", JsonNode.Parse(Env("PAGELOOM_TEMPLATE")));
Check((string?)template["name"] == ".NET SDK", "create");
var id = (string)template["id"]!;
Check((int?)(await client.Templates.PublishAsync(id))["number"] == 1, "publish");
var checkedData = await client.Templates.ValidateAsync(id, new JsonObject
{
    ["data"] = new JsonObject { ["number"] = "A-1" }, ["version"] = 1, ["layout"] = true,
});
Check((bool?)checkedData["ok"] == true && (int?)checkedData["pages"] == 1, "validate");
var pdf = await client.Templates.GenerateAsync(id, new JsonObject
{
    ["data"] = new JsonObject { ["number"] = "A-1" }, ["version"] = 1, ["fileName"] = "a1.pdf",
});
Check(StartsWith(pdf.Bytes, "%PDF-") && pdf.FileName == "a1.pdf", "generate");
var html = await client.Html.RenderAsync(new JsonObject
{
    ["document"] = new JsonObject { ["html"] = "<h1>{{title}}</h1>" }, ["data"] = new JsonObject { ["title"] = "Hi" },
});
Check(StartsWith(html.Bytes, "%PDF-"), "html");
var job = await client.Jobs.CreateAsync(new JsonObject
{
    ["templateId"] = id,
    ["version"] = 1,
    ["records"] = new JsonArray(new JsonObject { ["number"] = "1" }, new JsonObject { ["number"] = "2" }),
    ["nameField"] = "number",
});
var done = await client.Jobs.WaitAsync((string)job["id"]!, TimeSpan.FromMilliseconds(100), TimeSpan.FromSeconds(60));
Check((string?)done["status"] == "succeeded" && StartsWith(await client.Jobs.DownloadAsync(done), "PK"), "job");
var copy = await client.Templates.ImportBundleAsync(".NET copy", await client.Templates.ExportAsync(id, 1));
Check((string?)copy["name"] == ".NET copy", "bundle");
Check((await client.Credits.GetAsync())["balance"] is JsonValue balance && balance.TryGetValue(out long _), "credits");
try
{
    await client.Templates.GetAsync("nope");
    Check(false, "error");
}
catch (PageloomException error)
{
    Check(error.Status == 404 && error.RequestId is not null && error.Code.Length > 0, "error");
}
var now = long.Parse(Env("WEBHOOK_NOW"));
var webhookEvent = Webhooks.Verify(Env("WEBHOOK_BODY"), Env("WEBHOOK_HEADER"), ["whsec_old", Env("WEBHOOK_SECRET")], 300, now);
Check((string?)webhookEvent["type"] == "template.published", "webhook");
try
{
    Webhooks.Verify(Env("WEBHOOK_BODY") + " ", Env("WEBHOOK_HEADER"), [Env("WEBHOOK_SECRET")], 300, now);
    Check(false, "webhook-tampered");
}
catch (WebhookSignatureException)
{
    Check(true, "webhook-tampered");
}
