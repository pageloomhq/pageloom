# Tutorial: public forms

A public form link lets anyone with the link fill in a template's data and download their own PDF,
such as a certificate request or an event ticket. They never see the template, only a form made
from its data schema.

## 1. Prepare the template

The form is built from the template's data schema, so give each field a clear name, mark the
required ones and add rules (lengths, formats, allowed values). Try it yourself first: on the
template page, choose **Fill in** to fill the same form inside the studio and preview the PDF.

## 2. Make a link

On the template page, open **Form links** and make a link. Choose:

- **Test** links are free and every page is marked TEST: use them to try the flow.
- **Live** links charge the workspace one credit per page made. Only owners and admins make them.
- An expiry date and a most-uses limit, if you want the link to stop on its own.

Over the API:

```bash
curl -X POST "$PAGELOOM_BASE_URL/v1/workspaces/$WORKSPACE/templates/$TEMPLATE/public-links" \
  -H "Authorization: Bearer $PAGELOOM_API_KEY" -H "Content-Type: application/json" \
  -d '{ "name": "Workshop certificates", "mode": "live", "environment": "production",
        "maxUses": 200, "expiresAt": "2027-03-31" }'
```

The token is in this answer only. The form is at `/f/<token>` on your studio's address.

## 3. Share it

Send the link or put it on your site. People see the form's name and fields, fill them in, and get
the PDF straight away. Data that does not pass the check is refused with the reasons and is never
charged. Pageloom does not keep what people type.

Expired, used-up and deleted links all answer the same "not found", so a link cannot be probed.

## Abuse

Every form has a **Report this form** link. Reports go to Pageloom staff, who can suspend a
workspace that misuses forms.
