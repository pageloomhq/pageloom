// Runs one cron of the app once, in its own process: `bun test/run-cron.ts <name>`. Tests use it
// because a temenos test app stopped in the test process would stop the app the other tests share.
import { testApp } from 'temenos/testing';
import './env';
import { app } from '../src/app';

const name = process.argv[2];
if (!name) throw new Error('Name the cron to run.');
const t = testApp(app);
try {
  await t.ready();
  await t.queue.run(name);
} finally {
  await t.stop();
}
process.exit(0);
