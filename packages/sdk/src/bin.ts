#!/usr/bin/env node
import { main } from './cli';

const stop = new AbortController();
process.on('SIGINT', () => stop.abort());
const code = await main(process.argv.slice(2), {
  env: process.env,
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  signal: stop.signal,
});
process.exit(code);
