# Merge, split and rotate PDFs

`POST /v1/workspaces/{workspaceId}/pdf/edit` makes one new PDF from the pages of PDFs you have
uploaded as assets. Use it to merge files, take some pages out of a file (split), put pages in a new
order, or turn pages. Pages are copied as they are, so text stays selectable and nothing is laid
out again.

## Upload the files

Upload each PDF to `POST /v1/workspaces/{workspaceId}/assets` and keep the `id` of each asset.

## Merge

Every page of every file, in the order of `files`:

```bash
curl -X POST "$API/v1/workspaces/$WS/pdf/edit" \
  -H "authorization: Bearer $KEY" -H 'content-type: application/json' \
  -d '{"files": ["<cover asset id>", "<report asset id>"], "fileName": "report"}' -o report.pdf
```

## Pick, reorder and rotate

`pages` lists the pages of the new file. `file` is an index into `files` (from 0), `page` counts
from 1, and `rotate` turns a page clockwise by 90, 180 or 270 degrees. A page turned by 90 or 270
degrees swaps its width and height.

```json
{
  "files": ["<scan asset id>", "<terms asset id>"],
  "pages": [
    { "file": 0, "page": 3 },
    { "file": 0, "page": 1, "rotate": 90 },
    { "file": 1, "page": 2 }
  ]
}
```

To split a file, call it once for each part with the pages of that part.

## Password and title

`password` takes the same shape as on generation: `owner` is required, `user` asks for a password
when the file is opened, and `permissions` lists what is allowed without the owner password
(`print`, `copy`, `modify`, `annotate`). `title` is the title a PDF reader shows.

## Limits and billing

- Up to 20 files and 2,000 pages, and 100 MB of files together.
- One credit per page of the new file. Send an `Idempotency-Key` header and a retry is free.
- A file that cannot be made (a page that does not exist, a damaged PDF, an asset that is not a
  PDF) is a 422 and costs nothing.
- With a test key it is free, but only for files of up to 3 pages, because copied pages cannot carry
  the TEST mark.
