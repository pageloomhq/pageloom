# Tutorial: your first template in the studio

You will make an invoice template from a starter, give it sample data, publish it and make a PDF
from your code. It takes about fifteen minutes.

## 1. Start from a starter

1. Sign in to the studio and open **Templates**.
2. Choose **New template**. The gallery shows each starter drawn by the engine, so what you see is
   what prints. Filter by style if you like, then pick **Invoice** and **Start from** it.

The editor opens with the page in the middle, the outline and the **Add** panel on the left and the
properties of whatever you select on the right.

## 2. Edit the document

- Click into any text and type. The toolbar sets bold, italic, styles, lists and alignment.
- Press `/` on an empty line for the quick menu: headings, tables, images, formulas, a contents list
  and more.
- Switch to **Design** to move, resize and align items on a design canvas, such as a logo in the
  corner. Arrow keys nudge by 1 pt, Shift+arrow by 10 pt.
- Double-click the top or bottom margin to edit the header and footer, and insert the page number.

## 3. Describe the data

Open the **Data** tab.

1. Paste an example into **Sample data JSON** and apply it, such as:

   ```json
   {
     "number": "A-001",
     "customer": { "name": "Ana Lima", "email": "ana@example.com" },
     "items": [
       { "description": "Design work", "quantity": 10, "price": 85 },
       { "description": "Printing", "quantity": 1, "price": 120 }
     ]
   }
   ```

2. Choose **Make from sample data** to get a field for each value, then tighten the rules: make
   `number` required, give `email` the email format, and set at least one row for `items`.
3. Bind text and tables to fields. Select the items table and, under **Table data**, choose the
   `items` list and a field for each column.

Problems show live as you edit. Add more sample data sets, such as a long invoice that runs to
three pages, and switch between them with **Preview with**.

## 4. Check and publish

The **Check** tab lists design problems: low-contrast text, tiny text, low-resolution pictures,
missing alternative text. Fix the errors, then press **Publish**. The publish dialog compares the
draft with the last version on each sample data set, and warns about changes that would break
data your code already sends.

Publishing makes version 1. On the template page, under **Environments**, choose **Deploy to
Production**.

## 5. Generate from your code

Make a test key in **API keys**, then:

```ts
import { writeFile } from 'node:fs/promises';
import { Pageloom } from '@pageloom/sdk';

const pageloom = new Pageloom({
  apiKey: process.env.PAGELOOM_API_KEY!,
  workspaceId: process.env.PAGELOOM_WORKSPACE_ID!,
  baseUrl: process.env.PAGELOOM_BASE_URL!,
});

const pdf = await pageloom.templates.generate('<template id>', {
  environment: 'production',
  data: {
    number: 'A-002',
    customer: { name: 'Raj Patel', email: 'raj@example.com' },
    items: [{ description: 'Consulting', quantity: 4, price: 150 }],
  },
});
await writeFile('invoice-A-002.pdf', pdf.bytes);
```

Test keys are free and mark each page TEST. When the data does not fit, the call throws a
`PageloomError` with code `DATA_INVALID` and every problem in `details.errors`.

## Next

- Let people fill the template in themselves: [Public forms](/tutorials/public-forms).
- Make thousands at once: [Bulk PDFs from a spreadsheet](/tutorials/bulk-from-spreadsheet).
