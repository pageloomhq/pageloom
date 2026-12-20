# Pageloom for .NET

```csharp
var pageloom = new PageloomClient("sk_test_...", workspaceId, "https://api.example.com");
var pdf = await pageloom.Templates.GenerateAsync(templateId, new JsonObject
{
    ["environment"] = "production", ["data"] = new JsonObject { ["number"] = "A-1" },
});
await File.WriteAllBytesAsync(pdf.FileName ?? "out.pdf", pdf.Bytes);
```

Bodies and answers are `System.Text.Json.Nodes`. Templates, `Html.RenderAsync`, jobs (`CreateAsync`,
`GetAsync`, `WaitAsync`, `DownloadAsync`), assets, credits and `Webhooks.Verify`. .NET 8, no
dependencies. See `../README.md`.
