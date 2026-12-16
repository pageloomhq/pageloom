// What the playground starts with: an invoice that shows a header, a footer with page numbers and data.
export const SAMPLE = {
  body: `<style>
  body { font-family: 'Noto Sans'; font-size: 10pt; color: #1f2430 }
  h1 { font-size: 20pt; margin: 0 0 4pt }
  .muted { color: #5b6472 }
  table { width: 100%; border-collapse: collapse; margin-top: 16pt }
  th { text-align: left; border-bottom: 1pt solid #1f2430; padding: 4pt }
  td { border-bottom: 0.5pt solid #c9ced8; padding: 4pt }
  .num { text-align: right }
</style>
<h1>Invoice {{number}}</h1>
<p class="muted">Issued {{formatDate issued "long"}} to {{customer}}</p>
<table>
  <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th></tr></thead>
  <tbody>
    {{#each items}}<tr><td>{{name}}</td><td class="num">{{qty}}</td><td class="num">{{formatCurrency price "EUR"}}</td></tr>{{/each}}
  </tbody>
</table>
<p class="num"><strong>Total {{formatCurrency total "EUR"}}</strong></p>`,
  header: `<div style="display:flex;color:#5b6472;font-size:8pt"><span style="flex:1">Harbour Lane Print Co-op</span><span class="title"></span></div>`,
  footer: `<p style="text-align:center;font-size:8pt;margin:0">Page <span class="pageNumber"></span> of <span class="totalPages"></span></p>`,
  data: JSON.stringify(
    {
      number: 'INV-2041',
      issued: '2026-12-16',
      customer: 'Ada Lovelace',
      items: [
        { name: 'Letterpress posters', qty: 40, price: 3.5 },
        { name: 'Binding, 12 books', qty: 12, price: 18 },
        { name: 'Proofs', qty: 1, price: 25 },
      ],
      total: 381,
    },
    null,
    2,
  ),
  options: JSON.stringify(
    { page: { size: 'A4', margins: '22mm' }, metadata: { title: 'Invoice INV-2041' } },
    null,
    2,
  ),
};
