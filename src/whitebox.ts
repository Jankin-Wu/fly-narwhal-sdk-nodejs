import fs from 'node:fs';
import path from 'node:path';
import type { SdkMode } from './config';
import { WhiteboxSigningError, WhiteboxUnavailableError } from './errors';
import { WHITEBOX_ABI_VERSION, WHITEBOX_LIB } from './generated/build-info';

export interface WhiteboxSigner {
  /** Returns the 32-character lowercase-hex AES-128-CMAC. */
  sign(message: string): string;
}

export interface AsyncWhiteboxSigner {
  sign(message: string): Promise<string>;
  /** Rejects queued work and releases an owned worker. Safe to call repeatedly. */
  close(): void;
}

export interface WhiteboxLoadOptions {
  mode: SdkMode;
  path?: string;
  signer?: WhiteboxSigner;
  libName?: string | null;
}

export async function loadWhiteboxSignerAsync(
  options: WhiteboxLoadOptions,
): Promise<AsyncWhiteboxSigner | WhiteboxSigner | null> {
  if (options.signer) return options.signer;
  if (options.mode === 'dev') return null;

  const { WorkerWhiteboxSigner } = await import('./whitebox-worker-signer');
  const workerSigner = new WorkerWhiteboxSigner(options);
  await workerSigner.ready;
  return workerSigner;
}

/**
 * Loads the c-shared white-box signer through koffi.
 *
 * Dev builds return null. Release builds require the library and fail closed:
 * a request must never be sent without its build proof. Prefer
 * loadWhiteboxSignerAsync in applications so loading and signing run off-thread.
 */
export function loadWhiteboxSigner(options: WhiteboxLoadOptions): WhiteboxSigner | null {
  if (options.signer) return options.signer;
  if (options.mode === 'dev') return null;

  const libName = options.libName ?? WHITEBOX_LIB;
  if (!libName) {
    throw new WhiteboxUnavailableError(
      'release build but no white-box library was selected; run "node scripts/prepare-native.mjs"',
    );
  }
  const libPath =
    options.path ?? path.resolve(__dirname, '..', '..', 'native', libName);
  if (!fs.existsSync(libPath)) {
    throw new WhiteboxUnavailableError(
      `white-box library not found at ${libPath} (release mode requires it). ` +
        'Run scripts/prepare-native.mjs, or build with --mode dev.',
    );
  }

  // koffi is optional so dev-only consumers do not have to install it.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const koffi: any = require('koffi');
  const library = koffi.load(libPath);

  const getAbiVersion = library.func('uint32_t fnwb_get_abi_version()');
  const signNative = library.func(
    'int32_t fnwb_sign(uint8_t *message, size_t messageLength, uint8_t *output, size_t capacity, size_t *outputLength)',
  );
  const zeroize = library.func('void fnwb_zeroize(uint8_t *buffer, size_t length)');
  const lastErrorCode = library.func('const char *fnwb_last_error_code()');

  const abiVersion = Number(getAbiVersion());
  if (abiVersion !== WHITEBOX_ABI_VERSION) {
    throw new WhiteboxUnavailableError(
      `Unsupported fly_narwhal_wb ABI version: ${abiVersion}`,
    );
  }

  const SIGNATURE_LENGTH = 32;
  const OK = 0;

  return {
    sign(message: string): string {
      const messageBuffer = Buffer.from(message, 'utf8');
      const messagePointer = koffi.alloc('uint8_t', Math.max(messageBuffer.length, 1));
      const lengthPointer = koffi.alloc('size_t', 1);
      let outputPointer: any = null;
      try {
        koffi.encode(messagePointer, 'uint8_t', messageBuffer, messageBuffer.length);
        const probeCode = Number(
          signNative(messagePointer, messageBuffer.length, null, 0, lengthPointer),
        );
        if (probeCode !== OK) {
          throw new WhiteboxSigningError(describeError(lastErrorCode(), probeCode));
        }
        const requiredLength = Number(koffi.decode(lengthPointer, 'size_t'));
        if (requiredLength !== SIGNATURE_LENGTH) {
          throw new WhiteboxSigningError(
            `Unexpected fly_narwhal_wb signature length: ${requiredLength}`,
          );
        }
        outputPointer = koffi.alloc('uint8_t', requiredLength);
        const code = Number(
          signNative(
            messagePointer,
            messageBuffer.length,
            outputPointer,
            requiredLength,
            lengthPointer,
          ),
        );
        if (code !== OK) {
          throw new WhiteboxSigningError(describeError(lastErrorCode(), code));
        }
        const outputLength = Number(koffi.decode(lengthPointer, 'size_t'));
        if (outputLength !== requiredLength) {
          throw new WhiteboxSigningError(
            `Unexpected fly_narwhal_wb output length: ${outputLength}`,
          );
        }
        const bytes = koffi.decode(outputPointer, 'uint8_t', requiredLength);
        return Buffer.from(bytes).toString('utf8');
      } finally {
        if (outputPointer) {
          zeroize(outputPointer, SIGNATURE_LENGTH);
          koffi.free(outputPointer);
        }
        zeroize(messagePointer, messageBuffer.length);
        koffi.free(messagePointer);
        koffi.free(lengthPointer);
      }
    },
  };
}

function describeError(detail: unknown, code: number): string {
  const text = typeof detail === 'string' && detail.length > 0 ? detail : 'unknown';
  return `White-box signing failed (${code}): ${text}`;
}
