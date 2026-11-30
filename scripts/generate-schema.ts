// Writes the published JSON Schema of template model v2.
// Run after changing packages/core/src/model/schema; a core test fails when the file is stale.
import { join } from 'node:path';
import { templateSchema } from '../packages/core/src/model/schema/document';

const out = join(import.meta.dir, '../packages/core/schema/template-v2.schema.json');
await Bun.write(out, `${JSON.stringify(templateSchema, null, 2)}\n`);
console.log(`wrote ${out}`);
