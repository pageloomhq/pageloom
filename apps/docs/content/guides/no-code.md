# Zapier, Make and n8n

Pageloom has apps for Zapier, Make and n8n, so you can make PDFs from a form submission, a new
spreadsheet row or a CRM deal without writing code.

## What they do

| Tool | Actions | Triggers |
|---|---|---|
| Zapier | Generate a PDF, start a bulk job | Job finished |
| Make | Generate a PDF, start a job | Watch jobs |
| n8n | Generate a PDF, start a job | Job finished |

Each one signs in with an API key from **API keys** in the studio. Use a test key while you build:
it is free and marks each page TEST. `GET /v1/key` shows which workspace and scopes a key has, and
the apps use it to check the connection.

## Typical flow

1. Trigger: a new row in a spreadsheet, or a new order.
2. Action: **Generate a PDF** with the template, the environment (`production`) and the fields
   mapped from the trigger.
3. Next step: attach the file to an email, save it to cloud storage or post it to a chat.

For many documents at once, start a bulk job and continue when the **Job finished** trigger fires.

The apps are in the repository under `integrations/`. They are not yet listed in the Zapier, Make and
n8n directories; until then, install them as private apps from that folder.
