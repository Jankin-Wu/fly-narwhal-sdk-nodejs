import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildDataJsonMd5,
  buildFnwbMessage,
  decodeBase64UrlNoPadding,
  decryptResponseEnvelope,
  generateAuthx,
  generateFnauth,
  generateSignx,
  parseFnk2,
} from '../dist/src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(
  fs.readFileSync(path.resolve(here, '..', 'conformance', 'vectors.json'), 'utf8'),
);

test('dataJsonMd5 matches the golden vectors', () => {
  assert.equal(buildDataJsonMd5(), vectors.dataJsonMd5.empty);
  assert.equal(
    buildDataJsonMd5(vectors.dataJsonMd5.sortedQuery.input),
    vectors.dataJsonMd5.sortedQuery.md5,
  );
});

test('FNK2 key id and derived signing key match', () => {
  const code = parseFnk2(vectors.fnk2.code);
  assert.ok(code);
  assert.equal(code.keyIdHex, vectors.fnk2.keyIdHex);
  assert.equal(code.signKey.toString('hex'), vectors.fnk2.signKeyHex);
});

test('Fnauth signature matches the golden vector', () => {
  const code = parseFnk2(vectors.fnk2.code);
  assert.ok(code);
  const signature = generateFnauth({
    method: vectors.fnauth.method,
    url: vectors.fnauth.url,
    keyIdHex: code.keyIdHex,
    signKey: code.signKey,
    instanceId: vectors.fnauth.instanceId,
    ts: vectors.fnauth.ts,
    nonce: vectors.fnauth.nonce,
  });
  assert.equal(signature.sig, vectors.fnauth.expectedHex);
  assert.match(signature.header, /^keyid=/);
});

test('FNWB2 canonical message matches the golden vector', () => {
  assert.equal(
    buildFnwbMessage({
      method: 'GET',
      url: '/api/danmu/get',
      ts: '1731000000000',
      nonce: '00112233445566778899aabbccddeeff',
      dataJsonMd5: 'bea65d55300ad20387d9fcf8b69d050a',
      instanceId: 'macos-arm64-fn-0123456789abcdef',
      fnauthSig:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    }),
    vectors.fnwbMessage,
  );
});

test('Authx and Signx match the golden vectors', () => {
  const generated = generateAuthx(vectors.authx.path, {
    query: vectors.authx.query,
    nonce: vectors.authx.nonce,
    timestamp: vectors.authx.timestamp,
  });
  assert.equal(generated.header, vectors.authx.header);
  assert.equal(generated.dataJsonMd5, vectors.authx.dataJsonMd5);
  assert.equal(
    generateSignx({
      path: vectors.authx.path,
      authx: generated,
      authCode: vectors.fnk2.code,
      query: vectors.authx.query,
    }),
    vectors.authx.signx,
  );
});

test('v2 response envelope decrypts to the golden plaintext', () => {
  const code = parseFnk2(vectors.responseDecrypt.code);
  assert.ok(code);
  const keyx = decodeBase64UrlNoPadding(vectors.responseDecrypt.keyxBase64Url);
  const plaintext = decryptResponseEnvelope(
    vectors.responseDecrypt.payloadBase64Url,
    code.signKey,
    keyx,
  );
  assert.equal(plaintext, vectors.responseDecrypt.plaintext);
});
