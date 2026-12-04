import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FlyNarwhalClient,
  Transport,
  UnsupportedAuthCodeError,
  WhiteboxUnavailableError,
  buildDataJsonMd5,
  buildFnwbMessage,
  decodeBase64UrlNoPadding,
  parseFnk2,
  resolveConfig,
} from '../dist/src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(
  fs.readFileSync(path.resolve(here, '..', 'conformance', 'vectors.json'), 'utf8'),
);
const code = vectors.fnk2.code;
const instanceId = 'macos-arm64-fn-0123456789abcdef';

function recordingFetch(calls) {
  return async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ code: 0, msg: 'ok', data: '9.9.9' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

test('dev requests sign with Fnauth but never send Fnwb', async () => {
  const calls = [];
  const client = await FlyNarwhalClient.create({
    baseUrl: 'http://127.0.0.1:9',
    authCode: code,
    instanceId,
    mode: 'dev',
    fetchImpl: recordingFetch(calls),
  });
  assert.equal(await client.server.getVersion(), '9.9.9');
  const headers = calls[0].init.headers;
  assert.ok(headers.Fnauth);
  assert.equal(headers.Fnwb, undefined);
  assert.equal(headers['X-Fn-Instance-Id'], instanceId);
  assert.ok(headers.Keyx);
});

test('release requests carry Fnwb bound to the Fnauth values', async () => {
  const calls = [];
  const messages = [];
  const signer = {
    sign(message) {
      messages.push(message);
      return '0123456789abcdef0123456789abcdef';
    },
  };
  const client = await FlyNarwhalClient.create({
    baseUrl: 'http://127.0.0.1:9',
    authCode: code,
    instanceId,
    mode: 'release',
    whiteboxSigner: signer,
    fetchImpl: recordingFetch(calls),
  });
  await client.server.getVersion();
  const headers = calls[0].init.headers;
  assert.equal(headers.Fnwb, 'v=2&sig=0123456789abcdef0123456789abcdef');
  const parts = new URLSearchParams(headers.Fnauth);
  assert.deepEqual(messages, [
    buildFnwbMessage({
      method: 'GET',
      url: '/api/config/version',
      ts: parts.get('ts'),
      nonce: parts.get('nonce'),
      dataJsonMd5: buildDataJsonMd5(),
      instanceId,
      fnauthSig: parts.get('sig'),
    }),
  ]);
});

test('media requests use Authx and never Fnauth/Fnwb', async () => {
  const calls = [];
  const client = await FlyNarwhalClient.create({
    baseUrl: 'http://127.0.0.1:9',
    authCode: code,
    token: 'test-token',
    mode: 'dev',
    fetchImpl: recordingFetch(calls),
  });
  await client.media.mediaDbList();
  const headers = calls[0].init.headers;
  assert.ok(headers.Authx);
  assert.ok(headers.Signx);
  assert.equal(headers.Authorization, 'test-token');
  assert.equal(headers['x-trim-client'], 'web');
  assert.equal(headers.Fnauth, undefined);
  assert.equal(headers.Fnwb, undefined);
});

test('encrypted JSON payloads are decoded before reaching models', async () => {
  const fnk2 = parseFnk2(code);
  assert.ok(fnk2);
  const vector = vectors.responseDecrypt;
  const config = resolveConfig({
    baseUrl: 'http://127.0.0.1:9',
    authCode: code,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          code: 0,
          msg: 'ok',
          data: vector.payloadBase64Url,
          encrypted: true,
          success: true,
        }),
        { status: 200 },
      ),
  });
  const transport = new Transport({
    config,
    mode: 'dev',
    instanceId,
    code: fnk2,
    signer: null,
    keyx: decodeBase64UrlNoPadding(vector.keyxBase64Url),
  });
  assert.deepEqual(await transport.get('/api/client/me'), { a: 1 });
});

test('release mode fails when no white-box signer is available', async () => {
  await assert.rejects(
    FlyNarwhalClient.create({
      baseUrl: 'http://127.0.0.1:9',
      authCode: code,
      mode: 'release',
      whiteboxPath: '/nonexistent/libfly_narwhal_wb.dylib',
      fetchImpl: recordingFetch([]),
    }),
    (error) => error instanceof WhiteboxUnavailableError,
  );
});

test('missing FNK2 code fails /api requests with code 4101', async () => {
  const client = await FlyNarwhalClient.create({
    baseUrl: 'http://127.0.0.1:9',
    mode: 'dev',
    fetchImpl: recordingFetch([]),
  });
  await assert.rejects(client.server.getVersion(), (error) => {
    assert.ok(error instanceof UnsupportedAuthCodeError);
    assert.equal(error.code, 4101);
    return true;
  });
});

test('business errors map to typed exceptions', async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ code: 4108, msg: 'build proof required' }), {
      status: 200,
    });
  const client = await FlyNarwhalClient.create({
    baseUrl: 'http://127.0.0.1:9',
    authCode: code,
    mode: 'dev',
    fetchImpl,
  });
  await assert.rejects(client.server.getVersion(), (error) => {
    assert.equal(error.code, 4108);
    assert.equal(error.name, 'BuildProofRequiredError');
    return true;
  });
});
