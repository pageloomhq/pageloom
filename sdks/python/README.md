# pageloom (Python)

```python
from pageloom import Pageloom, PageloomError

pageloom = Pageloom(api_key="sk_test_...", workspace_id="...", base_url="https://api.example.com")
pdf = pageloom.templates.generate(template_id, {"number": "A-1"}, environment="production")
open(pdf.file_name or "out.pdf", "wb").write(pdf.bytes)
```

Templates (`list`, `get`, `create`, `save_draft`, `publish`, `deploy`, `validate`, `generate`,
`import_template`, `export`, `import_bundle`), `html.render`, jobs (`create`, `get`, `wait`,
`download`), assets (`upload`, `list`, `get`, `delete`), `credits.get` and `verify_webhook`.
Standard library only. See `../README.md`.
