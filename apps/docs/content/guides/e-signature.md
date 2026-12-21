# E-signature

Send a filled template to people to sign. Each signer gets a personal link, reads the document,
and signs by typing their name or drawing. The signed copy ends with a signing record page.

## Prepare the template

Add a **Signature** block for each person who signs, with a data path such as `sign.buyer`. Publish
the template and deploy it to production.

## Send it

```http
POST /v1/workspaces/{workspaceId}/templates/{templateId}/signing-requests
```

```json
{
  "name": "Lease, flat 4B",
  "data": { "client": "Ada Lovelace" },
  "order": "sequential",
  "signers": [
    { "name": "Ada Lovelace", "email": "ada@example.com", "fields": ["sign.buyer"] },
    { "name": "Sam Seller", "email": "sam@example.com", "fields": ["sign.seller"] }
  ]
}
```

- `order`: `sequential` (default) asks each signer after the one before has signed; `parallel` asks
  everyone at once.
- Each signer asked gets their link by email, and the answer's `links` carries them once.
- The document is charged once, one credit per page. A test key is free and marks it TEST.

## Signing

The signer opens `/s/<token>`, reads the document, agrees to sign electronically, and types their
name or draws. Declining closes the request for everyone.

## The signed copy

```http
GET /v1/workspaces/{workspaceId}/signing-requests/{requestId}/pdf
```

Once everyone has signed, this is the signed document followed by the signing record: each signer's
name, email, and when and how they signed. Before that, it shows the signatures given so far.

## From the studio

On a template's **Fill in** page, a template with signature blocks shows **Send for signing**. Fill
in the data, name each signer and tick the signature blocks they sign, then choose whether they sign
one after another or all at once. The requests sent from the template are listed there, with their
current or signed copy.
