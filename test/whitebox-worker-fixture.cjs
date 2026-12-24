// Deterministic worker protocol fixture used to exercise lifecycle races.
const { parentPort } = require('node:worker_threads');
const { createHash } = require('node:crypto');
parentPort.postMessage({ type: 'ready' });
parentPort.on('message', ({ id, message }) => {
  if (message === 'crash') process.exit(7);
  if (message === 'slow') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
  if (message === 'error') {
    parentPort.postMessage({ type: 'error', id, message: 'fixture signing failure' });
  } else {
    parentPort.postMessage({ type: 'result', id, signature: createHash('md5').update(message).digest('hex') });
  }
});
