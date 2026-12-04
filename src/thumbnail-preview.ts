import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

import { FlyNarwhalError } from './errors';
import type { ThumbnailGenerateRequest, ThumbnailStatus } from './models';

/** The low-level thumbnail calls the preview service needs. */
export interface ThumbnailPreviewSource {
  thumbnailStatus(options: {
    guid: string;
    filePath?: string;
  }): Promise<ThumbnailStatus>;

  generateThumbnails(request: ThumbnailGenerateRequest): Promise<ThumbnailStatus>;

  thumbnailSprite(options: {
    guid: string;
    index: number;
    generation: number;
  }): Promise<Buffer>;
}

/** One frame's position inside a sprite sheet. */
export interface ThumbnailFrame {
  frameIndex: number;
  sheetIndex: number;
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ThumbnailLayoutFields {
  intervalMs: number;
  thumbWidth: number;
  thumbHeight: number;
  tileCols: number;
  tileRows: number;
  sheetCount: number;
  durationMs: number;
  generation: number;
}

export function isThumbnailReady(status: ThumbnailStatus): boolean {
  return (
    status.status === 'COMPLETED' &&
    !status.stale &&
    layoutFields(status) !== null
  );
}

function layoutFields(status: ThumbnailStatus): ThumbnailLayoutFields | null {
  const {
    intervalMs,
    thumbWidth,
    thumbHeight,
    tileCols,
    tileRows,
    sheetCount,
    generation,
  } = status;
  if (
    intervalMs === null ||
    intervalMs <= 0 ||
    thumbWidth === null ||
    thumbWidth <= 0 ||
    thumbHeight === null ||
    thumbHeight <= 0 ||
    tileCols === null ||
    tileCols <= 0 ||
    tileRows === null ||
    tileRows <= 0 ||
    sheetCount === null ||
    sheetCount <= 0 ||
    generation === null ||
    generation <= 0
  ) {
    return null;
  }
  return {
    intervalMs,
    thumbWidth,
    thumbHeight,
    tileCols,
    tileRows,
    sheetCount,
    durationMs: status.durationMs ?? 0,
    generation,
  };
}

/** Addressable frames: the sheet capacity capped by the media duration. */
export function thumbnailTotalFrames(status: ThumbnailStatus): number {
  if (!isThumbnailReady(status)) return 0;
  const layout = layoutFields(status)!;
  const capacity =
    layout.sheetCount * layout.tileCols * layout.tileRows;
  const fromDuration = Math.ceil(layout.durationMs / layout.intervalMs);
  return Math.max(1, Math.min(capacity, fromDuration));
}

/**
 * Maps a timestamp to a sheet cell. Null for unusable metadata or a negative
 * timestamp; times past the media clamp to the last real frame.
 */
export function thumbnailFrameAt(
  status: ThumbnailStatus,
  timestampMs: number,
): ThumbnailFrame | null {
  if (!isThumbnailReady(status) || timestampMs < 0) return null;
  const frames = thumbnailTotalFrames(status);
  if (frames <= 0) return null;
  const layout = layoutFields(status)!;
  const frameIndex = Math.min(
    Math.floor(timestampMs / layout.intervalMs),
    frames - 1,
  );
  const perSheet = layout.tileCols * layout.tileRows;
  const sheetIndex = Math.floor(frameIndex / perSheet);
  const cell = frameIndex % perSheet;
  const col = cell % layout.tileCols;
  const row = Math.floor(cell / layout.tileCols);
  return {
    frameIndex,
    sheetIndex,
    col,
    row,
    x: col * layout.thumbWidth,
    y: row * layout.thumbHeight,
    width: layout.thumbWidth,
    height: layout.thumbHeight,
  };
}

export interface ThumbnailPreviewConfig {
  /** Defaults to `<os.tmpdir()>/.flynarwhal/thumbnail_sprites`. */
  cacheDir?: string;
  /** Total sprite-sheet bytes kept on disk. */
  maxDiskBytes?: number;
  /** Decoded sheets kept in memory; a 3200x1800 sheet is roughly 23MB RGBA. */
  maxMemorySheets?: number;
  pollIntervalMs?: number;
  generationTimeoutMs?: number;
  prefetchAdjacentSheets?: boolean;
}

export interface GetThumbnailOptions {
  guid: string;
  filePath: string;
  timestampMs: number;
  throwOnUnavailable?: boolean;
}

/** Thrown only when `throwOnUnavailable` is requested. */
export class ThumbnailPreviewUnavailableError extends FlyNarwhalError {}

interface DecodedSheet {
  width: number;
  height: number;
  data: Uint8Array;
}

const DEFAULT_DISK_BYTES = 500 * 1024 * 1024;
const DEFAULT_MEMORY_SHEETS = 4;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_GENERATION_TIMEOUT_MS = 60_000;
const CACHE_DIRECTORY_NAME = 'thumbnail_sprites';

/**
 * Ready-to-use hover thumbnails for one FlyNarwhal media guid.
 *
 * A call resolves the task status (with `filePath`, so scan-generated sprites
 * can be adopted), triggers generation when needed, polls until ready, maps the
 * timestamp to a sheet cell, and returns that cell as PNG.
 */
export class ThumbnailPreviewService {
  private readonly source: ThumbnailPreviewSource;
  private readonly cacheDir: string;
  private readonly maxDiskBytes: number;
  private readonly maxMemorySheets: number;
  private readonly pollIntervalMs: number;
  private readonly generationTimeoutMs: number;
  private readonly prefetchAdjacentSheets: boolean;

  private readonly readyMetadata = new Map<string, ThumbnailStatus>();
  private readonly statusInFlight = new Map<
    string,
    Promise<ThumbnailStatus | null>
  >();
  private readonly tokens = new Map<string, number>();
  private readonly failedSheets = new Set<string>();
  private readonly sheetInFlight = new Map<
    string,
    Promise<DecodedSheet | null>
  >();
  private readonly cropInFlight = new Map<
    string,
    Promise<Buffer | null>
  >();
  private readonly decodedSheets = new Map<string, DecodedSheet>();

  constructor(
    source: ThumbnailPreviewSource,
    config: ThumbnailPreviewConfig = {},
  ) {
    this.source = source;
    this.cacheDir =
      config.cacheDir ??
      path.join(os.tmpdir(), '.flynarwhal', CACHE_DIRECTORY_NAME);
    this.maxDiskBytes = config.maxDiskBytes ?? DEFAULT_DISK_BYTES;
    this.maxMemorySheets =
      config.maxMemorySheets ?? DEFAULT_MEMORY_SHEETS;
    this.pollIntervalMs =
      config.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.generationTimeoutMs =
      config.generationTimeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS;
    this.prefetchAdjacentSheets = config.prefetchAdjacentSheets ?? true;
  }

  /**
   * Returns the cropped frame as PNG bytes, or null when the task cannot be
   * prepared, the sheet cannot be fetched/decoded, or network/IO fails.
   */
  async getThumbnail(options: GetThumbnailOptions): Promise<Buffer | null> {
    try {
      const result = await this.resolveThumbnail(options);
      if (result === null && options.throwOnUnavailable === true) {
        throw new ThumbnailPreviewUnavailableError(
          'no thumbnail is available for this guid and timestamp',
        );
      }
      return result;
    } catch (error) {
      if (options.throwOnUnavailable === true) {
        if (error instanceof ThumbnailPreviewUnavailableError) throw error;
        throw new ThumbnailPreviewUnavailableError(
          `thumbnail preview failed: ${(error as Error).message}`,
        );
      }
      return null;
    }
  }

  /** Best-effort background warm-up; never throws. */
  async prefetch(options: {
    guid: string;
    filePath: string;
    timestampMs: number;
  }): Promise<void> {
    try {
      await this.getThumbnail(options);
    } catch {
      // Best effort only.
    }
  }

  /**
   * Drops status/failed-sheet state. Without a guid it resets everything.
   * Disk cache is untouched; use clearCache for that.
   */
  invalidate(options: { guid?: string } = {}): void {
    const guid = options.guid;
    if (guid === undefined) {
      const guids = new Set([
        ...this.tokens.keys(),
        ...this.readyMetadata.keys(),
        ...this.statusInFlight.keys(),
      ]);
      for (const key of guids) {
        this.tokens.set(key, (this.tokens.get(key) ?? 0) + 1);
      }
      this.readyMetadata.clear();
      this.statusInFlight.clear();
      this.failedSheets.clear();
      return;
    }
    this.tokens.set(guid, (this.tokens.get(guid) ?? 0) + 1);
    this.readyMetadata.delete(guid);
    this.statusInFlight.delete(guid);
    for (const key of [...this.failedSheets]) {
      if (key.startsWith(`${guid}#`)) this.failedSheets.delete(key);
    }
  }

  /** Deletes cached sheets for one guid (or all), plus decoded memory. */
  async clearCache(options: { guid?: string } = {}): Promise<void> {
    const guid = options.guid;
    if (guid === undefined) {
      this.failedSheets.clear();
      this.decodedSheets.clear();
      try {
        await fs.rm(this.cacheDir, { recursive: true, force: true });
      } catch {
        // Best effort.
      }
      return;
    }

    const prefix = `${guidHash(guid)}_`;
    for (const key of [...this.failedSheets]) {
      if (key.startsWith(`${guid}#`)) this.failedSheets.delete(key);
    }
    for (const key of [...this.decodedSheets.keys()]) {
      if (key.startsWith(`${guid}#`)) this.decodedSheets.delete(key);
    }
    try {
      const entries = await fs.readdir(this.cacheDir, {
        withFileTypes: true,
      });
      await Promise.all(
        entries
          .filter(
            (entry) => entry.isFile() && entry.name.startsWith(prefix),
          )
          .map((entry) =>
            fs.unlink(path.join(this.cacheDir, entry.name)).catch(() => {}),
          ),
      );
    } catch {
      // Best effort.
    }
  }

  /** Releases decoded sheets; later calls recreate them as needed. */
  dispose(): void {
    this.decodedSheets.clear();
  }

  private async resolveThumbnail(
    options: GetThumbnailOptions,
  ): Promise<Buffer | null> {
    const { guid, filePath, timestampMs } = options;
    if (!guid) return null;
    const token = this.tokens.get(guid) ?? 0;
    const metadata = await this.ensureReady(guid, filePath);
    if (!metadata || !isThumbnailReady(metadata)) return null;
    if ((this.tokens.get(guid) ?? 0) !== token) return null;

    const frame = thumbnailFrameAt(metadata, timestampMs);
    if (!frame) return null;

    const generation = metadata.generation!;
    const sheet = frame.sheetIndex;
    const key = `${guid}#${generation}#${sheet}`;
    if (this.failedSheets.has(key)) return null;

    const decoded = await this.loadSheet(guid, generation, sheet);
    if (!decoded) return null;
    if ((this.tokens.get(guid) ?? 0) !== token) return null;

    const cropKey = `${guid}#${generation}#${frame.frameIndex}`;
    const png = await this.cropShared(cropKey, decoded, frame);
    if (!png) {
      this.failedSheets.add(key);
      return null;
    }
    if ((this.tokens.get(guid) ?? 0) !== token) return null;
    this.prefetchAdjacent(guid, metadata, sheet);
    return png;
  }

  private ensureReady(
    guid: string,
    filePath: string,
  ): Promise<ThumbnailStatus | null> {
    const cached = this.readyMetadata.get(guid);
    if (cached && isThumbnailReady(cached)) return Promise.resolve(cached);
    const pending = this.statusInFlight.get(guid);
    if (pending) return pending;
    const future = this.resolveReady(guid, filePath).finally(() => {
      this.statusInFlight.delete(guid);
    });
    this.statusInFlight.set(guid, future);
    return future;
  }

  private async resolveReady(
    guid: string,
    filePath: string,
  ): Promise<ThumbnailStatus | null> {
    const token = this.tokens.get(guid) ?? 0;
    let status: ThumbnailStatus;
    try {
      status = await this.source.thumbnailStatus({ guid, filePath });
    } catch {
      return null;
    }
    if ((this.tokens.get(guid) ?? 0) !== token) return null;
    if (isThumbnailReady(status)) {
      this.readyMetadata.set(guid, status);
      return status;
    }
    if (status.status === 'PENDING' || status.status === 'IN_PROGRESS') {
      return this.pollUntilReady(guid, filePath, token, status);
    }

    try {
      status = await this.source.generateThumbnails({ guid, filePath });
    } catch {
      return null;
    }
    if ((this.tokens.get(guid) ?? 0) !== token) return null;
    if (isThumbnailReady(status)) {
      this.readyMetadata.set(guid, status);
      return status;
    }
    if (status.status === 'FAILED') return null;
    return this.pollUntilReady(guid, filePath, token, status);
  }

  private async pollUntilReady(
    guid: string,
    filePath: string,
    token: number,
    initial: ThumbnailStatus,
  ): Promise<ThumbnailStatus | null> {
    const deadline = Date.now() + this.generationTimeoutMs;
    let status = initial;
    while (Date.now() < deadline) {
      if ((this.tokens.get(guid) ?? 0) !== token) return null;
      if (isThumbnailReady(status)) {
        this.readyMetadata.set(guid, status);
        return status;
      }
      if (status.status === 'FAILED') return null;
      await delay(this.pollIntervalMs);
      if ((this.tokens.get(guid) ?? 0) !== token) return null;
      try {
        status = await this.source.thumbnailStatus({ guid, filePath });
      } catch {
        return null;
      }
    }
    return null;
  }

  private loadSheet(
    guid: string,
    generation: number,
    sheet: number,
  ): Promise<DecodedSheet | null> {
    const key = `${guid}#${generation}#${sheet}`;
    const cached = this.decodedSheets.get(key);
    if (cached) {
      this.decodedSheets.delete(key);
      this.decodedSheets.set(key, cached);
      return Promise.resolve(cached);
    }
    const pending = this.sheetInFlight.get(key);
    if (pending) return pending;

    const future = this.resolveSheet(guid, generation, sheet, key).finally(
      () => {
        this.sheetInFlight.delete(key);
      },
    );
    this.sheetInFlight.set(key, future);
    return future;
  }

  private async resolveSheet(
    guid: string,
    generation: number,
    sheet: number,
    key: string,
  ): Promise<DecodedSheet | null> {
    try {
      let bytes = await this.readDisk(guid, generation, sheet);
      if (!bytes) {
        const fetched = await this.source.thumbnailSprite({
          guid,
          index: sheet,
          generation,
        });
        if (!fetched || fetched.length === 0) {
          this.failedSheets.add(key);
          return null;
        }
        bytes = fetched;
        await this.writeDisk(guid, generation, sheet, bytes);
      }
      const decoded = decodeJpeg(bytes);
      if (!decoded) {
        this.failedSheets.add(key);
        return null;
      }
      this.putDecoded(key, decoded);
      return decoded;
    } catch {
      this.failedSheets.add(key);
      return null;
    }
  }

  private putDecoded(key: string, sheet: DecodedSheet): void {
    this.decodedSheets.delete(key);
    this.decodedSheets.set(key, sheet);
    while (this.decodedSheets.size > this.maxMemorySheets) {
      const oldest = this.decodedSheets.keys().next().value as
        | string
        | undefined;
      if (oldest === undefined) break;
      this.decodedSheets.delete(oldest);
    }
  }

  private prefetchAdjacent(
    guid: string,
    metadata: ThumbnailStatus,
    sheet: number,
  ): void {
    if (!this.prefetchAdjacentSheets) return;
    const sheets = metadata.sheetCount ?? 0;
    const generation = metadata.generation!;
    for (const adjacent of [sheet - 1, sheet + 1]) {
      if (adjacent < 0 || adjacent >= sheets) continue;
      const key = `${guid}#${generation}#${adjacent}`;
      if (this.failedSheets.has(key)) continue;
      if (this.decodedSheets.has(key)) continue;
      if (this.sheetInFlight.has(key)) continue;
      void this.loadSheet(guid, generation, adjacent).catch(() => null);
    }
  }

  private cropShared(
    cropKey: string,
    sheet: DecodedSheet,
    frame: ThumbnailFrame,
  ): Promise<Buffer | null> {
    const pending = this.cropInFlight.get(cropKey);
    if (pending) return pending;
    const future = Promise.resolve(this.crop(sheet, frame)).finally(() => {
      this.cropInFlight.delete(cropKey);
    });
    this.cropInFlight.set(cropKey, future);
    return future;
  }

  private crop(
    sheet: DecodedSheet,
    frame: ThumbnailFrame,
  ): Buffer | null {
    if (
      frame.x < 0 ||
      frame.y < 0 ||
      frame.width <= 0 ||
      frame.height <= 0 ||
      frame.x + frame.width > sheet.width ||
      frame.y + frame.height > sheet.height
    ) {
      return null;
    }
    const output = new PNG({
      width: frame.width,
      height: frame.height,
    });
    for (let row = 0; row < frame.height; row++) {
      const sourceStart =
        ((frame.y + row) * sheet.width + frame.x) * 4;
      const sourceEnd = sourceStart + frame.width * 4;
      output.data.set(
        sheet.data.subarray(sourceStart, sourceEnd),
        row * frame.width * 4,
      );
    }
    return PNG.sync.write(output);
  }

  private fileName(guid: string, generation: number, index: number): string {
    return `${guidHash(guid)}_g${generation}_${index}.jpg`;
  }

  private async readDisk(
    guid: string,
    generation: number,
    index: number,
  ): Promise<Buffer | null> {
    try {
      return await fs.readFile(
        path.join(this.cacheDir, this.fileName(guid, generation, index)),
      );
    } catch {
      return null;
    }
  }

  private async writeDisk(
    guid: string,
    generation: number,
    index: number,
    bytes: Buffer,
  ): Promise<void> {
    try {
      await fs.mkdir(this.cacheDir, { recursive: true });
      await fs.writeFile(
        path.join(this.cacheDir, this.fileName(guid, generation, index)),
        bytes,
      );
      await this.evictIfNeeded();
    } catch {
      // Cache writes are best effort.
    }
  }

  private async evictIfNeeded(): Promise<void> {
    try {
      const entries = await fs.readdir(this.cacheDir, {
        withFileTypes: true,
      });
      const files: { path: string; size: number; mtimeMs: number }[] = [];
      let total = 0;
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const fullPath = path.join(this.cacheDir, entry.name);
        const stat = await fs.stat(fullPath);
        files.push({
          path: fullPath,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
        total += stat.size;
      }
      if (total <= this.maxDiskBytes) return;
      files.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const file of files) {
        if (total <= this.maxDiskBytes) break;
        total -= file.size;
        await fs.unlink(file.path).catch(() => {});
      }
    } catch {
      // Best effort.
    }
  }
}

function guidHash(guid: string): string {
  return createHash('sha256').update(guid, 'utf8').digest('hex');
}

function decodeJpeg(bytes: Buffer): DecodedSheet | null {
  try {
    const decoded = jpeg.decode(bytes, {
      useTArray: true,
      formatAsRGBA: true,
    });
    return {
      width: decoded.width,
      height: decoded.height,
      data: decoded.data,
    };
  } catch {
    return null;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
