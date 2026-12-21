# Marketplace

The marketplace is where workspaces share templates. Installing one copies it, with its pictures and
fonts, into your workspace. Sharing and installing are free.

## Share a template

Publish a version first. On the template's page, under **Marketplace**, choose **List on the
marketplace**, pick the version, a category and a one-line summary, and confirm that your workspace
owns the design, its pictures and fonts, and lets anyone use copies of it. The studio draws the first
page from the version's sample data as the listing's picture.

Through the API:

```http
PUT /v1/workspaces/{workspaceId}/templates/{templateId}/listing
```

```json
{
  "version": 3,
  "summary": "A course certificate with the course name in large type.",
  "category": "certificates",
  "tags": ["course", "award"],
  "preview": "<the first page as PNG, base64>",
  "agree": true
}
```

Listing again replaces the version. Later changes to the template are not shared until you list
again. `DELETE` on the same address takes it off the marketplace; copies already installed stay.
Only owners and admins can list or unlist.

## Find and install

The **Marketplace** page lists templates, most installed first, with search and categories.
**Install** copies the template into your workspace and opens it.

```http
GET /v1/workspaces/{workspaceId}/marketplace?q=certificate&category=certificates&sort=new
POST /v1/workspaces/{workspaceId}/marketplace/{listingId}/install
```

Selling templates is not offered yet.
