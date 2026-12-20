"""The shared SDK scenario (sdks/README.md) against a running api; prints `ok <step>` lines."""

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "src"))

from pageloom import Pageloom, PageloomError, WebhookSignatureError, verify_webhook  # noqa: E402

env = os.environ


def check(condition: bool, step: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL {step}")
    print(f"ok {step}", flush=True)


client = Pageloom(env["PAGELOOM_API_KEY"], env["PAGELOOM_WORKSPACE_ID"], env["PAGELOOM_BASE_URL"])
template = client.templates.create("Python SDK", template=json.loads(env["PAGELOOM_TEMPLATE"]))
check(template["name"] == "Python SDK", "create")
version = client.templates.publish(template["id"])
check(version["number"] == 1, "publish")
checked = client.templates.validate(template["id"], {"number": "A-1"}, version=1, layout=True)
check(checked["ok"] is True and checked["pages"] == 1, "validate")
pdf = client.templates.generate(template["id"], {"number": "A-1"}, version=1, file_name="a1.pdf")
check(pdf.bytes[:5] == b"%PDF-" and pdf.file_name == "a1.pdf", "generate")
html = client.html.render({"html": "<h1>{{title}}</h1>"}, data={"title": "Hi"})
check(html.bytes[:5] == b"%PDF-", "html")
job = client.jobs.create(template["id"], [{"number": "1"}, {"number": "2"}], version=1, name_field="number")
done = client.jobs.wait(job["id"], interval=0.1, timeout=60)
check(done["status"] == "succeeded" and client.jobs.download(done)[:2] == b"PK", "job")
bundle = client.templates.export(template["id"], version=1)
copy = client.templates.import_bundle("Python copy", bundle)
check(copy["name"] == "Python copy", "bundle")
check(isinstance(client.credits.get()["balance"], int), "credits")
try:
    client.templates.get("nope")
    check(False, "error")
except PageloomError as error:
    check(error.status == 404 and bool(error.request_id) and bool(error.code), "error")
event = verify_webhook(env["WEBHOOK_BODY"], env["WEBHOOK_HEADER"], ["whsec_old", env["WEBHOOK_SECRET"]], now=int(env["WEBHOOK_NOW"]))
check(event["type"] == "template.published", "webhook")
try:
    verify_webhook(env["WEBHOOK_BODY"] + " ", env["WEBHOOK_HEADER"], env["WEBHOOK_SECRET"], now=int(env["WEBHOOK_NOW"]))
    check(False, "webhook-tampered")
except WebhookSignatureError:
    check(True, "webhook-tampered")
