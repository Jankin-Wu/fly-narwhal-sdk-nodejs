import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildDataJsonMd5,
  buildFnwbMessage,
  checkCronExpression,
  CronExpression,
  CronFormatError,
  decodeBase64UrlNoPadding,
  decryptResponseEnvelope,
  generateFnauth,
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

test('cron validation matches the cross-language golden vectors', () => {
  for (const c of vectors.cron.cases) {
    assert.equal(
      CronExpression.isValid(c.expression),
      c.valid,
      `valid mismatch for "${c.expression}"`,
    );
    if (c.valid) {
      const parsed = CronExpression.parse(c.expression);
      assert.equal(parsed.fields.length, c.fields);
      assert.equal(parsed.describe(), c.description,
        `description mismatch for "${c.expression}"`);
    } else {
      assert.throws(() => CronExpression.parse(c.expression), CronFormatError);
      const check = checkCronExpression(c.expression);
      assert.equal(check.valid, false);
      assert.equal(check.reason, c.reason, `reason for "${c.expression}"`);
    }
  }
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
