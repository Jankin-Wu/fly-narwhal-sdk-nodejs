import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { WhiteboxSigningError, WhiteboxUnavailableError } from './errors';
import type { AsyncWhiteboxSigner, WhiteboxLoadOptions } from './whitebox';

export type WhiteboxWorkerReply =
  | { type: 'ready' }
  | { type: 'unavailable'; message: string }
  | { type: 'result'; id: number; signature: string }
  | { type: 'error'; id: number; message: string };

/** Internal worker owner. A referenced worker keeps pending work alive, but not an idle client. */
export class WorkerWhiteboxSigner implements AsyncWhiteboxSigner {
  private readonly worker: Worker;
  private readonly pending = new Map<number, {
    resolve: (signature: string) => void;
    reject: (error: Error) => void;
  }>();
  private nextId = 0;
  private failure?: Error;
  private initialized = false;
  private resolveReady!: () => void;
  private rejectReady!: (error: Error) => void;
  readonly ready: Promise<void>;

  constructor(
    options: Omit<WhiteboxLoadOptions, 'signer'>,
    workerPath = path.join(__dirname, 'whitebox-worker.js'),
  ) {
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.worker = new Worker(workerPath, { workerData: options });
    this.worker.on('message', (reply: WhiteboxWorkerReply) => this.onReply(reply));
    this.worker.on('error', (error) => this.fail(
      this.initialized
        ? new WhiteboxSigningError(`White-box worker failed: ${error.message}`)
        : new WhiteboxUnavailableError(`White-box worker failed to load: ${error.message}`),
    ));
    this.worker.on('exit', (code) => this.fail(
      this.initialized
        ? new WhiteboxSigningError(`White-box worker exited unexpectedly (${code})`)
        : new WhiteboxUnavailableError(`White-box worker exited before loading (${code})`),
    ));
  }

  sign(message: string): Promise<string> {
    if (this.failure) return Promise.reject(this.failure);
    if (!this.initialized) {
      return this.ready.then(() => this.sign(message));
    }
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.ref();
      try {
        this.worker.postMessage({ id, message });
      } catch (error) {
        this.fail(new WhiteboxSigningError(`White-box worker request failed: ${String(error)}`));
      }
    });
  }

  close(): void {
    this.fail(new WhiteboxSigningError('White-box signer is closed'));
  }

  private onReply(reply: WhiteboxWorkerReply): void {
    if (this.failure) return;
    if (reply.type === 'ready') {
      this.initialized = true;
      this.worker.unref();
      this.resolveReady();
    } else if (reply.type === 'unavailable') {
      this.fail(new WhiteboxUnavailableError(reply.message));
    } else {
      const request = this.pending.get(reply.id);
      if (!request) return;
      this.pending.delete(reply.id);
      if (reply.type === 'error') {
        request.reject(new WhiteboxSigningError(reply.message));
      } else if (!/^[0-9a-f]{32}$/.test(reply.signature)) {
        request.reject(new WhiteboxSigningError('Invalid white-box signature'));
      } else {
        request.resolve(reply.signature);
      }
      if (this.pending.size === 0) this.worker.unref();
    }
  }

  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    this.rejectReady(error);
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
    this.worker.unref();
    void this.worker.terminate().catch(() => { /* The worker may already have exited. */ });
  }
}
