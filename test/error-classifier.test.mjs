import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AuthCodeError,
  BuildProofRequiredError,
  classifyFlyNarwhalError,
  ClientVersionTooLowError,
  FlyNarwhalError,
  HttpError,
  LegacyAuthDisabledError,
  SdkConfigError,
  ServerUnreachableError,
  UnsupportedAuthCodeError,
  WhiteboxSigningError,
  WhiteboxUnavailableError,
} from '../dist/src/index.js';

test('maps config and white-box setup failures', () => {
  assert.equal(classifyFlyNarwhalError(new SdkConfigError('bad config')).kind, 'config');
  assert.equal(
    classifyFlyNarwhalError(new WhiteboxUnavailableError('missing library')).kind,
    'config',
  );
  assert.equal(
    classifyFlyNarwhalError(new WhiteboxSigningError('signing failed')).kind,
    'config',
  );
});

test('maps unreachable and timeout errors as retryable network errors', () => {
  const timeout = new Error('slow');
  timeout.name = 'TimeoutError';
  for (const error of [
    new ServerUnreachableError('down', { path: '/api/x' }),
    timeout,
  ]) {
    const info = classifyFlyNarwhalError(error);
    assert.equal(info.kind, 'network');
    assert.equal(info.retryable, true);
  }
});

test('maps every authorization code to authCode', () => {
  for (let code = 4101; code <= 4107; code++) {
    const info = classifyFlyNarwhalError(
      new AuthCodeError(code, 'auth rejected', '/api/x'),
    );
    assert.equal(info.kind, 'authCode');
    assert.equal(info.code, code);
    assert.equal(info.retryable, false);
    assert.equal(info.message, 'auth rejected');
  }
  const unsupported = classifyFlyNarwhalError(
    new UnsupportedAuthCodeError('need FNK2'),
  );
  assert.equal(unsupported.kind, 'authCode');
  assert.equal(unsupported.code, 4101);
});

test('maps client version, build proof, and legacy auth errors', () => {
  const version = classifyFlyNarwhalError(
    new ClientVersionTooLowError('upgrade', '/api/x'),
  );
  assert.equal(version.kind, 'clientVersion');
  assert.equal(version.code, 4001);

  assert.equal(
    classifyFlyNarwhalError(new BuildProofRequiredError('proof required')).kind,
    'buildProof',
  );
  assert.equal(
    classifyFlyNarwhalError(new LegacyAuthDisabledError('legacy disabled')).kind,
    'legacyAuthDisabled',
  );
});

test('marks 404 on a listed feature path as unsupportedFeature', () => {
  const path = '/api/analysis/thumbnails/scan/config';
  const info = classifyFlyNarwhalError(
    new HttpError('HTTP 404', 404, path),
    { unsupportedPaths: [path] },
  );
  assert.equal(info.kind, 'unsupportedFeature');
  assert.equal(info.httpStatus, 404);
  assert.equal(info.retryable, false);
});

test('leaves an unlisted 404 as a non-retryable HTTP error', () => {
  const info = classifyFlyNarwhalError(
    new HttpError('HTTP 404', 404, '/api/analysis/thumbnails/status'),
    { unsupportedPaths: ['/api/analysis/thumbnails/scan/config'] },
  );
  assert.equal(info.kind, 'http');
  assert.equal(info.retryable, false);
});

test('retries 5xx and does not retry other 4xx', () => {
  const serverError = classifyFlyNarwhalError(
    new HttpError('HTTP 503', 503, '/api/x'),
  );
  assert.equal(serverError.kind, 'http');
  assert.equal(serverError.retryable, true);

  for (const status of [400, 401, 404, 429]) {
    const info = classifyFlyNarwhalError(
      new HttpError(`HTTP ${status}`, status, '/api/x'),
    );
    assert.equal(info.kind, 'http');
    assert.equal(info.retryable, false, `status ${status}`);
  }

  const baseServer = classifyFlyNarwhalError(
    new FlyNarwhalError('HTTP 502', { httpStatus: 502 }),
  );
  assert.equal(baseServer.kind, 'http');
  assert.equal(baseServer.retryable, true);

  const baseClient = classifyFlyNarwhalError(
    new FlyNarwhalError('HTTP 400', { httpStatus: 400 }),
  );
  assert.equal(baseClient.kind, 'http');
  assert.equal(baseClient.retryable, false);
});

test('maps business envelopes and leaves bare exceptions unknown', () => {
  const business = classifyFlyNarwhalError(
    new FlyNarwhalError('business failed', { code: 500 }),
  );
  assert.equal(business.kind, 'business');
  assert.equal(business.code, 500);
  assert.equal(business.retryable, false);
  assert.equal(business.message, 'business failed');

  const bare = classifyFlyNarwhalError(new FlyNarwhalError('bare failure'));
  assert.equal(bare.kind, 'unknown');
  assert.equal(bare.retryable, false);

  const arbitrary = classifyFlyNarwhalError(new TypeError('boom'));
  assert.equal(arbitrary.kind, 'unknown');
  assert.match(arbitrary.message, /boom/);
});

test('recognizes typed codes even on a base exception', () => {
  assert.equal(
    classifyFlyNarwhalError(new FlyNarwhalError('too low', { code: 4001 })).kind,
    'clientVersion',
  );
  assert.equal(
    classifyFlyNarwhalError(new FlyNarwhalError('auth', { code: 4107 })).kind,
    'authCode',
  );
  assert.equal(
    classifyFlyNarwhalError(new FlyNarwhalError('proof', { code: 4108 })).kind,
    'buildProof',
  );
  assert.equal(
    classifyFlyNarwhalError(new FlyNarwhalError('legacy', { code: 4109 })).kind,
    'legacyAuthDisabled',
  );
});
