# Pageloom for Java

```java
Pageloom pageloom = new Pageloom("sk_test_...", workspaceId, "https://api.example.com");
Pdf pdf = pageloom.templates.generate(templateId, Map.of("environment", "production", "data", data));
Files.write(Path.of(pdf.fileName()), pdf.bytes());
```

Bodies are the API's JSON as maps and lists; answers are `Map<String, Object>` (whole numbers are
`Long`). Templates, `html.render`, jobs (`create`, `get`, `waitFor`, `download`), assets, credits and
`Webhooks.verify`. Java 17+, no dependencies (a small JSON reader is included). See `../README.md`.
