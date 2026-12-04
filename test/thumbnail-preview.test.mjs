import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

import {
  ThumbnailPreviewService,
  ThumbnailPreviewUnavailableError,
  isThumbnailReady,
  thumbnailFrameAt,
  thumbnailTotalFrames,
} from '../dist/src/index.js';

function readyStatus({
  generation = 1,
  intervalMs = 1000,
  durationMs = 4000,
  sheetCount = 1,
  status = 'COMPLETED',
  stale = false,
} = {}) {
  return {
    guid: 'g',
    status,
    stale,
    intervalMs,
    thumbWidth: 100,
    thumbHeight: 50,
    tileCols: 2,
    tileRows: 2,
    sheetCount,
    durationMs,
    generation,
    error: null,
    errorCode: null,
    raw: {},
  };
}

class FakeSource {
  constructor({ statuses, generated = null, sheet = null, sheetLoader = null, failSprites = false }) {
    this.statuses = statuses;
    this.generated = generated;
    this.sheet = sheet;
    this.sheetLoader = sheetLoader;
    this.failSprites = failSprites;
    this.statusCalls = 0;
    this.generateCalls = 0;
    this.spriteCalls = 0;
    this.spriteKeys = [];
    this.statusIndex = 0;
    this.lastStatusFilePath = null;
    this.lastGeneratedFilePath = null;
  }

  async thumbnailStatus(options) {
    this.statusCalls++;
    this.lastStatusFilePath = options.filePath;
    const index = this.statusIndex < this.statuses.length
      ? this.statusIndex
      : this.statuses.length - 1;
    this.statusIndex++;
    const response = this.statuses[index];
    if (response instanceof Error) throw response;
    return response;
  }

  async generateThumbnails(request) {
    this.generateCalls++;
    this.lastGeneratedFilePath = request.filePath;
    if (!this.generated) throw new Error('no generated status');
    if (this.generated instanceof Error) throw this.generated;
    return this.generated;
  }

  async thumbnailSprite(options) {
    this.spriteCalls++;
    this.spriteKeys.push(`${options.guid}#${options.index}`);
    if (this.failSprites) throw new Error('sprite failed');
    if (this.sheetLoader) return this.sheetLoader(options);
    if (!this.sheet) throw new Error('no sheet bytes');
    return this.sheet;
  }
}

function makeSheetJpeg() {
  const width = 200;
  const height = 100;
  const data = Buffer.alloc(width * height * 4);
  const cells = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
  ];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const col = Math.floor(x / 100);
      const row = Math.floor(y / 50);
      const color = cells[row * 2 + col];
      const offset = (y * width + x) * 4;
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = 255;
    }
  }
  return jpeg.encode({ data, width, height }, 100).data;
}

function centerPixel(pngBuffer) {
  const image = PNG.sync.read(pngBuffer);
  const offset = (Math.floor(image.height / 2) * image.width + Math.floor(image.width / 2)) * 4;
  return [...image.data.subarray(offset, offset + 4)];
}

function expectColor(pixel, red, green, blue) {
  assert.ok(Math.abs(pixel[0] - red) <= 6, `red ${pixel[0]} != ${red}`);
  assert.ok(Math.abs(pixel[1] - green) <= 6, `green ${pixel[1]} != ${green}`);
  assert.ok(Math.abs(pixel[2] - blue) <= 6, `blue ${pixel[2]} != ${blue}`);
  assert.equal(pixel[3], 255);
}

async function tempDir(t) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'fn_thumb_'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('layout maps frames, clamps past-duration times and rejects negatives', () => {
  const status = readyStatus();
  assert.equal(isThumbnailReady(status), true);
  assert.equal(thumbnailTotalFrames(status), 4);
  assert.equal(thumbnailFrameAt(status, -1), null);
  assert.equal(thumbnailFrameAt(status, 0).frameIndex, 0);
  assert.equal(thumbnailFrameAt(status, 999).col, 0);
  assert.equal(thumbnailFrameAt(status, 1000).col, 1);
  const last = thumbnailFrameAt(status, 999999);
  assert.equal(last.frameIndex, 3);
  assert.equal(last.row, 1);
  assert.equal(last.x, 100);
  assert.equal(last.y, 50);
  assert.equal(thumbnailFrameAt({ ...status, stale: true }, 0), null);
  assert.equal(thumbnailFrameAt({ ...status, generation: 0 }, 0), null);
});

test('returns a cropped PNG and serves repeats from memory', async (t) => {
  const cacheDir = await tempDir(t);
  const sheet = makeSheetJpeg();
  const source = new FakeSource({ statuses: [readyStatus()], sheet });
  const service = new ThumbnailPreviewService(source, {
    cacheDir,
    prefetchAdjacentSheets: false,
    pollIntervalMs: 5,
    generationTimeoutMs: 200,
  });
  t.after(() => service.dispose());

  const green = await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 1000,
  });
  assert.ok(green);
  assert.equal(green.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  expectColor(centerPixel(green), 0, 255, 0);

  const repeat = await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 1500,
  });
  assert.ok(repeat);

  const blue = await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 2000,
  });
  assert.ok(blue);
  expectColor(centerPixel(blue), 0, 0, 255);

  assert.equal(source.statusCalls, 1);
  assert.equal(source.spriteCalls, 1);
  assert.equal(source.lastStatusFilePath, '/media/movie.mkv');
});

test('disk cache survives a new service and a failing sprite loader', async (t) => {
  const cacheDir = await tempDir(t);
  const sheet = makeSheetJpeg();
  const first = new FakeSource({ statuses: [readyStatus()], sheet });
  const serviceOne = new ThumbnailPreviewService(first, {
    cacheDir,
    prefetchAdjacentSheets: false,
  });
  t.after(() => serviceOne.dispose());
  assert.ok(await serviceOne.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  }));
  assert.equal(first.spriteCalls, 1);
  const files = (await fs.promises.readdir(cacheDir)).filter((name) => name.endsWith('.jpg'));
  assert.equal(files.length, 1);
  assert.match(files[0], /_g1_0\.jpg$/);

  const second = new FakeSource({
    statuses: [readyStatus()],
    sheet,
    failSprites: true,
  });
  const serviceTwo = new ThumbnailPreviewService(second, {
    cacheDir,
    prefetchAdjacentSheets: false,
  });
  t.after(() => serviceTwo.dispose());
  const bytes = await serviceTwo.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  });
  assert.ok(bytes);
  assert.equal(second.spriteCalls, 0);
});

test('generation change misses the old disk and memory entries', async (t) => {
  const cacheDir = await tempDir(t);
  const sheet = makeSheetJpeg();
  const source = new FakeSource({ statuses: [readyStatus({ generation: 1 })], sheet });
  const service = new ThumbnailPreviewService(source, {
    cacheDir,
    prefetchAdjacentSheets: false,
  });
  t.after(() => service.dispose());

  assert.ok(await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  }));
  assert.equal(source.spriteCalls, 1);

  source.statuses = [readyStatus({ generation: 2 })];
  source.statusIndex = 0;
  service.invalidate({ guid: 'g' });
  assert.ok(await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  }));
  assert.equal(source.spriteCalls, 2);

  const names = await fs.promises.readdir(cacheDir);
  assert.ok(names.some((name) => name.endsWith('_g1_0.jpg')));
  assert.ok(names.some((name) => name.endsWith('_g2_0.jpg')));

  await service.clearCache({ guid: 'g' });
  assert.deepEqual(await fs.promises.readdir(cacheDir), []);
});

test('NONE status triggers generation and polls until ready', async (t) => {
  const cacheDir = await tempDir(t);
  const sheet = makeSheetJpeg();
  const source = new FakeSource({
    statuses: [
      readyStatus({ status: 'NONE' }),
      readyStatus({ status: 'PENDING' }),
      readyStatus({ status: 'IN_PROGRESS' }),
      readyStatus(),
    ],
    generated: readyStatus({ status: 'PENDING' }),
    sheet,
  });
  const service = new ThumbnailPreviewService(source, {
    cacheDir,
    prefetchAdjacentSheets: false,
    pollIntervalMs: 5,
    generationTimeoutMs: 500,
  });
  t.after(() => service.dispose());

  const bytes = await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  });
  assert.ok(bytes);
  assert.equal(source.generateCalls, 1);
  assert.equal(source.lastGeneratedFilePath, '/media/movie.mkv');
  assert.ok(source.statusCalls >= 4);
});

test('concurrent calls share one in-flight sheet load', async (t) => {
  const cacheDir = await tempDir(t);
  const sheet = makeSheetJpeg();
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const source = new FakeSource({
    statuses: [readyStatus()],
    sheetLoader: async () => {
      await blocked;
      return sheet;
    },
  });
  const service = new ThumbnailPreviewService(source, {
    cacheDir,
    prefetchAdjacentSheets: false,
  });
  t.after(() => service.dispose());

  const first = service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  });
  const second = service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 1000,
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(source.spriteCalls, 1);
  release();
  assert.ok(await first);
  assert.ok(await second);
  assert.equal(source.spriteCalls, 1);
});

test('prefetches adjacent sheets in the background', async (t) => {
  const cacheDir = await tempDir(t);
  const sheet = makeSheetJpeg();
  const source = new FakeSource({
    statuses: [readyStatus({ sheetCount: 2 })],
    sheet,
  });
  const service = new ThumbnailPreviewService(source, { cacheDir });
  t.after(() => service.dispose());

  await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(source.spriteKeys.includes('g#0'));
  assert.ok(source.spriteKeys.includes('g#1'));
});

test('failures degrade to null unless throwOnUnavailable is set', async (t) => {
  const cacheDir = await tempDir(t);
  const service = new ThumbnailPreviewService(
    new FakeSource({ statuses: [new Error('status failed')] }),
    { cacheDir },
  );
  t.after(() => service.dispose());

  assert.equal(await service.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  }), null);
  await assert.rejects(
    service.getThumbnail({
      guid: 'g',
      filePath: '/media/movie.mkv',
      timestampMs: 0,
      throwOnUnavailable: true,
    }),
    ThumbnailPreviewUnavailableError,
  );

  const badSheet = new ThumbnailPreviewService(
    new FakeSource({
      statuses: [readyStatus()],
      sheet: Buffer.from([1, 2, 3, 4]),
    }),
    { cacheDir },
  );
  t.after(() => badSheet.dispose());
  assert.equal(await badSheet.getThumbnail({
    guid: 'g',
    filePath: '/media/movie.mkv',
    timestampMs: 0,
  }), null);
});
