import { parentPort, workerData } from 'node:worker_threads';
import { WhiteboxSigningError, WhiteboxUnavailableError } from './errors';
import { loadWhiteboxSigner, type WhiteboxLoadOptions } from './whitebox';

interface WorkerRequest {
  id: number;
  message: string;
}

const port = parentPort;
if (!port) throw new Error('white-box worker requires a parent port');

let signer: ReturnType<typeof loadWhiteboxSigner>;
try {
  signer = loadWhiteboxSigner(workerData as WhiteboxLoadOptions);
  if (!signer) throw new WhiteboxUnavailableError('release worker loaded without a signer');
  port.postMessage({ type: 'ready' });
} catch (error) {
  port.postMessage({
    type: 'unavailable',
    message: error instanceof Error ? error.message : String(error),
  });
  port.close();
  throw error;
}

// The worker's message callback is intentionally synchronous: one native library
// instance signs one request at a time, avoiding concurrent koffi calls.
port.on('message', (request: WorkerRequest) => {
  try {
    const signature = signer!.sign(request.message);
    port.postMessage({ type: 'result', id: request.id, signature });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    port.postMessage({
      type: 'error',
      id: request.id,
      message: error instanceof WhiteboxSigningError
        ? detail
        : `White-box signing failed: ${detail}`,
    });
  }
});
