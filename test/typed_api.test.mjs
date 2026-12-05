import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FlyNarwhalClient,
  ServerEndpoints,
  gpuDecodeConfig,
} from '../dist/src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(
  fs.readFileSync(path.resolve(here, '..', 'conformance', 'vectors.json'), 'utf8'),
);
const code = vectors.fnk2.code;
const instanceId = 'macos-arm64-fn-0123456789abcdef';

function jsonResponse(data) {
  return new Response(JSON.stringify({ code: 0, msg: 'ok', data }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function bytesResponse(bytes) {
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: { 'content-type': 'image/jpeg' },
  });
}

function routingFetch(calls, routes) {
  return async (url, init) => {
    const parsed = new URL(url);
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push({ url: parsed, init, method });
    const handler = routes[`${method} ${parsed.pathname}`];
    if (!handler) return jsonResponse(null);
    return handler(parsed, init);
  };
}

async function clientFor(calls, routes) {
  return FlyNarwhalClient.create({
    serverBaseUrl: 'http://127.0.0.1:9',
    authCode: code,
    instanceId,
    mode: 'dev',
    fetchImpl: routingFetch(calls, routes),
  });
}

test('thumbnail generate/status/sprite use the typed surface', async () => {
  const calls = [];
  const client = await clientFor(calls, {
    [`POST ${ServerEndpoints.thumbnailsGenerate}`]: () =>
      jsonResponse({
        guid: 'g-1',
        status: 'QUEUED',
        stale: false,
        generation: 0,
      }),
    [`GET ${ServerEndpoints.thumbnailsStatus}`]: () =>
      jsonResponse({
        guid: 'g-1',
        status: 'COMPLETED',
        stale: false,
        intervalMs: 10000,
        thumbWidth: 320,
        thumbHeight: 180,
        tileCols: 5,
        tileRows: 5,
        sheetCount: 2,
        durationMs: 5400000,
        generation: 1,
      }),
    [`GET ${ServerEndpoints.thumbnailsSprite}`]: () =>
      bytesResponse([0xff, 0xd8, 0xff, 0xe0]),
  });

  const generated = await client.analysis.generateThumbnails({
    guid: 'g-1',
    filePath: '/media/show/e01.mkv',
    force: true,
  });
  assert.equal(generated.status, 'QUEUED');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    guid: 'g-1',
    file_path: '/media/show/e01.mkv',
    force: true,
  });

  const status = await client.analysis.thumbnailStatus({
    guid: 'g-1',
    filePath: '/media/show/e01.mkv',
  });
  assert.equal(status.status, 'COMPLETED');
  assert.equal(status.sheetCount, 2);
  assert.equal(status.generation, 1);
  assert.equal(status.errorCode, null);
  assert.equal(calls[1].url.searchParams.get('guid'), 'g-1');
  assert.equal(calls[1].url.searchParams.get('file_path'), '/media/show/e01.mkv');

  const sprite = await client.analysis.thumbnailSprite({
    guid: 'g-1',
    index: 0,
    generation: 1,
  });
  assert.deepEqual([...sprite], [0xff, 0xd8, 0xff, 0xe0]);
  assert.equal(calls[2].url.searchParams.get('index'), '0');
  assert.equal(calls[2].url.searchParams.get('generation'), '1');
});

test('thumbnail scan config, trigger, runs, failures and cron preview', async () => {
  const calls = [];
  const snapshot = {
    enabled: true,
    cron: '0 0 3 * * ?',
    dirs: ['/media/tv'],
    cronValid: true,
    scanState: 'RUNNING',
    scannedFiles: 12,
    lastRunId: 77,
    lastStatus: 'RUNNING',
    lastPhase: 'GENERATING',
    lastInaccessibleDirs: [],
  };
  const client = await clientFor(calls, {
    [`GET ${ServerEndpoints.thumbnailScanConfig}`]: () => jsonResponse(snapshot),
    [`POST ${ServerEndpoints.thumbnailScanConfig}`]: () => jsonResponse(snapshot),
    [`POST ${ServerEndpoints.thumbnailScanTrigger}`]: () => jsonResponse(snapshot),
    [`GET ${ServerEndpoints.thumbnailScanRun(77)}`]: () => jsonResponse(snapshot),
    [`GET ${ServerEndpoints.thumbnailScanRunFailures(77)}`]: () =>
      jsonResponse([
        { filePath: '/media/tv/e02.mkv', error: 'ffmpeg failed', kind: 'FILE' },
        { filePath: '/media/missing', error: 'access denied', kind: 'DIRECTORY' },
      ]),
    [`POST ${ServerEndpoints.thumbnailScanCronPreview}`]: () =>
      jsonResponse({ valid: true, nextRuns: [1000, 2000] }),
  });

  const config = await client.analysis.getThumbnailScanConfig();
  assert.equal(config.enabled, true);
  assert.deepEqual(config.dirs, ['/media/tv']);
  assert.equal(config.lastRunId, 77);

  const saved = await client.analysis.saveThumbnailScanConfig({
    enabled: true,
    cron: '0 0 3 * * ?',
    dirs: ['/media/tv'],
  });
  assert.equal(saved.cron, '0 0 3 * * ?');
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    enabled: true,
    cron: '0 0 3 * * ?',
    dirs: ['/media/tv'],
  });

  const triggered = await client.analysis.triggerThumbnailScan({
    dirs: ['/media/tv'],
  });
  assert.equal(triggered.lastRunId, 77);
  assert.deepEqual(JSON.parse(calls[2].init.body), { dirs: ['/media/tv'] });

  const run = await client.analysis.thumbnailScanRun(77);
  assert.equal(run.lastPhase, 'GENERATING');
  assert.equal(calls[3].url.pathname, ServerEndpoints.thumbnailScanRun(77));

  const failures = await client.analysis.thumbnailScanRunFailures(77);
  assert.equal(failures.length, 2);
  assert.equal(failures[0].kind, 'FILE');
  assert.equal(failures[1].kind, 'DIRECTORY');
  assert.equal(failures[1].filePath, '/media/missing');

  const preview = await client.analysis.previewThumbnailCron({
    cron: '0 0 3 * * ?',
    count: 2,
  });
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.nextRuns, [1000, 2000]);
  assert.deepEqual(JSON.parse(calls[5].init.body), {
    cron: '0 0 3 * * ?',
    count: 2,
  });
});

test('trigger without directories sends no body', async () => {
  const calls = [];
  const client = await clientFor(calls, {
    [`POST ${ServerEndpoints.thumbnailScanTrigger}`]: () =>
      jsonResponse({ enabled: false, cron: '', dirs: [], cronValid: false }),
  });
  await client.analysis.triggerThumbnailScan();
  assert.equal(calls[0].init.body, undefined);
});

test('server-wide GPU decode config read and save', async () => {
  const calls = [];
  const client = await clientFor(calls, {
    [`GET ${ServerEndpoints.gpuDecodeConfig}`]: () =>
      jsonResponse({
        hwAccel: 'gpu1',
        hwAccelEnabled: true,
        hwAccelCpuFallback: false,
        resolvedGpu: 'gpu1',
      }),
    [`POST ${ServerEndpoints.gpuDecodeConfig}`]: () =>
      jsonResponse({
        hwAccel: 'gpu0',
        hwAccelEnabled: false,
        hwAccelCpuFallback: true,
        resolvedGpu: 'gpu0',
      }),
  });

  const config = await client.analysis.getGpuDecodeConfig();
  assert.equal(config.hwAccel, 'gpu1');
  assert.equal(config.hwAccelEnabled, true);
  assert.equal(config.hwAccelCpuFallback, false);
  assert.equal(config.resolvedGpu, 'gpu1');
  assert.equal(calls[0].method, 'GET');

  const saved = await client.analysis.saveGpuDecodeConfig({
    hwAccel: 'gpu0',
    hwAccelEnabled: false,
    hwAccelCpuFallback: true,
  });
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    hw_accel: 'gpu0',
    hw_accel_enabled: false,
    hw_accel_cpu_fallback: true,
  });
  assert.equal(saved.hwAccel, 'gpu0');
  assert.equal(saved.resolvedGpu, 'gpu0');

  const defaults = gpuDecodeConfig({});
  assert.equal(defaults.hwAccel, 'none');
  assert.equal(defaults.hwAccelEnabled, true);
  assert.equal(defaults.hwAccelCpuFallback, true);
  assert.equal(defaults.resolvedGpu, 'none');
});

test('danmu source config read and every save item', async () => {
  const calls = [];
  const response = {
    dandan: { url: 'https://relay.example', enabled: true, priority: 0 },
    fallback_servers: [
      { id: 1, name: 'backup', url: 'https://b.example', enabled: true },
    ],
    dandan_account: {
      app_id: 'app',
      app_secret: 'secret',
      enabled: false,
      priority: 1,
    },
  };
  const client = await clientFor(calls, {
    [`GET ${ServerEndpoints.danmuSourceConfig}`]: () => jsonResponse(response),
    [`POST ${ServerEndpoints.danmuSourceConfigDandan}`]: () => jsonResponse(null),
    [`POST ${ServerEndpoints.danmuSourceConfigFallback}`]: () => jsonResponse(null),
    [`DELETE ${ServerEndpoints.danmuSourceConfigFallback}/1`]: () => jsonResponse(null),
    [`POST ${ServerEndpoints.danmuSourceConfigDandanAccount}`]: () => jsonResponse(null),
    [`POST ${ServerEndpoints.danmuSourceConfigDandanPreferred}`]: () => jsonResponse(null),
    [`POST ${ServerEndpoints.danmuSourceConfigDandanAccountTest}`]: () =>
      jsonResponse({ ok: true, detail: '弹弹play 官方服务连接成功' }),
  });

  const source = await client.danmu.getSourceConfig();
  assert.equal(source.dandan.url, 'https://relay.example');
  assert.equal(source.dandan.priority, 0);
  assert.equal(source.fallbackServers[0].name, 'backup');
  assert.equal(source.dandanAccount.appId, 'app');
  assert.equal(source.dandanAccount.enabled, false);

  await client.danmu.saveDandanRelay({
    url: 'https://relay.example',
    enabled: true,
    priority: 1,
  });
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    url: 'https://relay.example',
    enabled: true,
    priority: 1,
  });

  await client.danmu.saveFallbackServer({
    id: 1,
    name: 'backup',
    url: 'https://b.example',
    enabled: true,
  });
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    id: 1,
    name: 'backup',
    url: 'https://b.example',
    enabled: true,
  });

  await client.danmu.deleteFallbackServer(1);
  assert.equal(calls[3].method, 'DELETE');
  assert.equal(
    calls[3].url.pathname,
    `${ServerEndpoints.danmuSourceConfigFallback}/1`,
  );

  await client.danmu.saveDandanAccount({
    appId: 'app',
    appSecret: 'secret',
    enabled: true,
    priority: 0,
  });
  assert.deepEqual(JSON.parse(calls[4].init.body), {
    app_id: 'app',
    app_secret: 'secret',
    enabled: true,
    priority: 0,
  });

  await client.danmu.setDandanPreferred({ officialPreferred: true });
  assert.deepEqual(JSON.parse(calls[5].init.body), { official_preferred: true });

  const probe = await client.danmu.testDandanAccount({
    appId: 'app',
    appSecret: 'secret',
    enabled: false,
    priority: null,
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.detail, '弹弹play 官方服务连接成功');
  assert.deepEqual(JSON.parse(calls[6].init.body), {
    app_id: 'app',
    app_secret: 'secret',
    enabled: false,
  });
});
