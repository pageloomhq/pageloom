// Usage: bun run scripts/parse-pdf.ts <file.pdf>...  Prints the pages of each file, or why it is refused.
import { PdfParseError, pageGraph, parsePdf } from '../packages/pdf/src/index';

for (const path of Bun.argv.slice(2)) {
  try {
    const doc = parsePdf(await Bun.file(path).bytes());
    console.log(`${path}: ${doc.pageCount} page(s)`);
    for (let n = 1; n <= doc.pageCount; n++) {
      const page = doc.page(n);
      const graph = pageGraph(doc, page);
      console.log(
        `  ${n}: ${page.width} x ${page.height} pt, turned ${page.rotate}, ${graph.objects.size} objects, ${graph.contents.length} content stream(s)`,
      );
    }
  } catch (error) {
    if (!(error instanceof PdfParseError)) throw error;
    console.log(`${path}: refused (${error.code}) ${error.message}`);
  }
}
