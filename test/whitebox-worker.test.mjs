import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WorkerWhiteboxSigner } from '../dist/src/whitebox-worker-signer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'whitebox-worker-fixture.cjs');
const options = { mode: 'release', path: '/fixture', libName: 'fixture' };
const signature = (message) => createHash('md5').update(message).digest('hex');

test('worker signatures leave the main thread responsive and preserve concurrent results', async () => {
  const signer = new WorkerWhiteboxSigner(options, fixture);
  await signer.ready;
  let timerFired = false;
  const timer = setTimeout(() => { timerFired = true; }, 25);
  const first = signer.sign('slow');
  const second = signer.sign('second');
  assert.equal(await second, signature('second'));
  assert.equal(await first, signature('slow'));
  clearTimeout(timer);
  assert.equal(timerFired, true);
  signer.close();
  await assert.rejects(signer.sign('late'), /closed/);
});

test('worker signing errors reject only the affected request', async () => {
  const signer = new WorkerWhiteboxSigner(options, fixture);
  await signer.ready;
  await assert.rejects(signer.sign('error'), /fixture signing failure/);
  assert.equal(await signer.sign('ok'), signature('ok'));
  signer.close();
});

test('unexpected worker exits reject all queued signatures', async () => {
  const signer = new WorkerWhiteboxSigner(options, fixture);
  await signer.ready;
  const pending = [signer.sign('crash'), signer.sign('slow'), signer.sign('slow')];
  const results = await Promise.allSettled(pending);
  assert.ok(results.every((result) => result.status === 'rejected'));
  assert.match(results[0].reason.message, /exited unexpectedly/);
  await assert.rejects(signer.sign('after-crash'), /exited unexpectedly/);
});

test('close rejects pending signatures and subsequent work', async () => {
  const signer = new WorkerWhiteboxSigner(options, fixture);
  await signer.ready;
  const pending = signer.sign('slow');
  signer.close();
  await assert.rejects(pending, /closed/);
  await assert.rejects(signer.sign('later'), /closed/);
  signer.close();
});
