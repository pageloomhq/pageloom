# Tutorial: bulk PDFs from a spreadsheet

You will turn a spreadsheet of customers into one invoice PDF per customer, delivered as a zip. You
need a published, deployed template (see [Your first template](/tutorials/first-template)).

## In the studio

1. Open the template and choose **Bulk**.
2. Drop a CSV, TSV or `.xlsx` file. Pageloom suggests which column goes to which data field from the
   header row; change any that are wrong.
3. If several rows belong to one document, such as one row per invoice line, choose the column to
   group by. Rows with the same value become one record, and each row adds an item to its lists.
4. Fix the problems listed (missing required values, numbers that are not numbers), then start the
   job and download the zip when it is done.

## Over the API

### 1. Read the file into records

`POST .../spreadsheets/read` reads the file, maps columns to fields, converts values to each field's
type and runs the data check. It changes nothing and costs nothing.

```bash
curl "$PAGELOOM_BASE_URL/v1/workspaces/$WORKSPACE/spreadsheets/read" \
  -H "Authorization: Bearer $PAGELOOM_API_KEY" \
  -F file=@customers.xlsx \
  -F templateId=$TEMPLATE \
  -F environment=production
```

The answer lists the `columns`, the suggested `mapping` (one field path or `null` per column), the
`records` and any `problems` with the record number, code and path. To set the mapping yourself,
send it as a JSON list, and send `groupBy` as the index of the column to group rows by:

```bash
  -F 'mapping=["number","customer.name","customer.email","items.description","items.price"]' \
  -F groupBy=0
```

Up to 50,000 rows and 10,000 records are read from one file.

### 2. Start a job

```ts
const job = await pageloom.jobs.create({
  templateId,
  environment: 'production',
  output: 'zip',        // or 'merged' for one PDF
  records,              // from the read step
  nameField: 'number',  // names each PDF in the zip
});
const done = await pageloom.jobs.wait(job.id);
if (done.status === 'succeeded') {
  await writeFile('invoices.zip', await pageloom.jobs.download(done));
}
```

Each page costs one credit with a live key. Records that fail the data check are refused before the
job starts, so nothing is charged for them.

## Every month, on its own

A schedule runs a job on a cron expression in your time zone, from kept records or from a data link
(JSON, CSV or `.xlsx`) fetched at each run:

```bash
curl -X POST "$PAGELOOM_BASE_URL/v1/workspaces/$WORKSPACE/schedules" \
  -H "Authorization: Bearer $PAGELOOM_API_KEY" -H "Content-Type: application/json" \
  -d '{
    "name": "Monthly statements",
    "templateId": "'$TEMPLATE'",
    "environment": "production",
    "cron": "0 6 1 * *",
    "timeZone": "Europe/Berlin",
    "url": "https://example.com/exports/statements.csv",
    "output": "zip",
    "nameField": "number"
  }'
```

Add `deliverTo` to send each run's file somewhere: see [Webhooks and delivery](/tutorials/webhooks-and-delivery).
