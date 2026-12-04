import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadWhiteboxSigner } from '../dist/src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(
  fs.readFileSync(path.resolve(here, '..', 'conformance', 'vectors.json'), 'utf8'),
);

function nativeLibrary() {
  const osName =
    process.platform === 'darwin'
      ? 'darwin'
      : process.platform === 'win32'
        ? 'windows'
        : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const libName =
    osName === 'darwin'
      ? 'libfly_narwhal_wb.dylib'
      : osName === 'windows'
        ? 'fly_narwhal_wb.dll'
        : 'libfly_narwhal_wb.so';
  return path.join(here, '..', 'native', libName);
}

const lib = process.env.FLYWB_TEST_LIB ?? nativeLibrary();

test(
  'white-box signer produces a 32-char lowercase hex signature',
  { skip: !lib || !fs.existsSync(lib) },
  () => {
    const libName = path.basename(lib);
    const signer = loadWhiteboxSigner({ mode: 'release', path: lib, libName });
    assert.ok(signer);
    assert.match(signer.sign(vectors.fnwbMessage), /^[0-9a-f]{32}$/);
  },
);
