import { ServerEndpoints } from './endpoints';
import { classifyFlyNarwhalError } from './error-classifier';
import { FlyNarwhalError } from './errors';
import type { AnalysisStatus, EpisodeSegments } from './models';

/**
 * What `/api/analysis/status` is asked about.
 *
 * The server only distinguishes seasons and episodes; a TV's state is observed
 * through its seasons.
 */
export type AnalysisTargetType = 'season' | 'episode';

const TARGET_WIRE: Record<AnalysisTargetType, string> = {
  season: 'SEASON',
  episode: 'EPISODE',
};

/** The low-level analysis calls the watcher needs. */
export interface AnalysisWatcherSource {
  status(options: {
    type?: string;
    guid: string;
  }): Promise<AnalysisStatus | null>;

  segments(episodeGuid: string): Promise<EpisodeSegments>;
}

export interface AnalysisWatchOptions {
  type: AnalysisTargetType;
  guid: string;
  /** Delay between status requests. Defaults to 10 seconds. */
  pollIntervalMs?: number;
  /** Overall watch deadline. No deadline when omitted. */
  timeoutMs?: number;
  /**
   * How many times to keep polling when a forced submission has not reached a
   * running state yet. Mirrors the player's `startupRetryCount`.
   */
  startupGracePolls?: number;
  /** Fetch segments once an episode reaches a terminal non-failed state. */
  loadSegmentsOnSuccess?: boolean;
  signal?: AbortSignal;
}

export interface AnalysisSnapshot {
  type: AnalysisTargetType;
  guid: string;
  /** Null when the server has no record for this target. */
  status: AnalysisStatus | null;
  segments: EpisodeSegments | null;
  isTerminal: boolean;
  /** Set on a terminal failure, including a `FAILED` analysis status. */
  error: unknown | null;
}

export interface VersionGateResult {
  ok: boolean;
  /** The server's client-version message when `ok` is false. */
  message?: string;
}

/**
 * Polls analysis status until a terminal state, optionally loading segments.
 *
 * Network and request-timeout errors are retried; auth, business, and other
 * non-retryable errors end the stream with `AnalysisSnapshot.error`.
 */
export class AnalysisWatcher {
  constructor(private readonly source: AnalysisWatcherSource) {}

  async *watch(
    options: AnalysisWatchOptions,
  ): AsyncGenerator<AnalysisSnapshot> {
    const pollIntervalMs = options.pollIntervalMs ?? 10_000;
    const startupGracePolls = options.startupGracePolls ?? 0;
    const loadSegmentsOnSuccess = options.loadSegmentsOnSuccess ?? true;
    const deadline =
      options.timeoutMs === undefined ? null : Date.now() + options.timeoutMs;
    const signal = options.signal;

    let observedRunning = false;
    let graceRemaining = startupGracePolls;
    let lastStatus: AnalysisStatus | null = null;

    while (!signal?.aborted) {
      if (deadline !== null && Date.now() >= deadline) {
        yield terminal(options, lastStatus, null, timeoutError(options));
        return;
      }

      let status: AnalysisStatus | null = null;
      try {
        status = await this.source.status({
          type: TARGET_WIRE[options.type],
          guid: options.guid,
        });
        if (signal?.aborted) return;
        lastStatus = status;

        if (status !== null && isRunning(status)) {
          observedRunning = true;
        }

        if (!observedRunning && graceRemaining > 0) {
          graceRemaining--;
          yield snapshot(options, status, null, false, null);
        } else if (status === null || !isRunning(status)) {
          let segments: EpisodeSegments | null = null;
          if (
            loadSegmentsOnSuccess &&
            options.type === 'episode' &&
            status !== null &&
            status !== 'FAILED'
          ) {
            segments = await this.source.segments(options.guid);
          }
          if (signal?.aborted) return;
          yield terminal(
            options,
            status,
            segments,
            status === 'FAILED' ? failedError(options.guid) : null,
          );
          return;
        } else {
          yield snapshot(options, status, null, false, null);
        }
      } catch (error) {
        if (signal?.aborted) return;
        const info = classifyFlyNarwhalError(error);
        if (!info.retryable) {
          yield terminal(options, lastStatus, null, error);
          return;
        }
      }

      if (signal?.aborted) return;
      const remaining = deadline === null ? null : deadline - Date.now();
      if (remaining !== null && remaining <= 0) {
        yield terminal(options, lastStatus, null, timeoutError(options));
        return;
      }
      const wait =
        remaining !== null && remaining < pollIntervalMs
          ? remaining
          : pollIntervalMs;
      await delay(wait, signal);
    }
  }

  async waitForCompletion(
    options: AnalysisWatchOptions,
  ): Promise<AnalysisSnapshot> {
    for await (const snapshot of this.watch(options)) {
      if (snapshot.isTerminal) return snapshot;
    }
    throw new Error('analysis watch ended without a terminal snapshot');
  }

  /**
   * Probes the server's minimum-client-version gate.
   *
   * The gate runs before request validation on every non-config endpoint, so a
   * status query with an empty guid answers 4001 when the configured
   * `clientVersion` is too low. Any other failure means the gate did not reject
   * this client and is reported as `ok`.
   */
  async checkClientVersion(): Promise<VersionGateResult> {
    try {
      await this.source.status({ type: 'SEASON', guid: '' });
      return { ok: true };
    } catch (error) {
      const info = classifyFlyNarwhalError(error);
      if (info.kind === 'clientVersion') {
        return { ok: false, message: info.message };
      }
      return { ok: true };
    }
  }
}

function isRunning(status: AnalysisStatus): boolean {
  return (
    status === 'PREPARING' ||
    status === 'PENDING' ||
    status === 'IN_PROGRESS'
  );
}

function snapshot(
  options: AnalysisWatchOptions,
  status: AnalysisStatus | null,
  segments: EpisodeSegments | null,
  isTerminal: boolean,
  error: unknown | null,
): AnalysisSnapshot {
  return {
    type: options.type,
    guid: options.guid,
    status,
    segments,
    isTerminal,
    error,
  };
}

function terminal(
  options: AnalysisWatchOptions,
  status: AnalysisStatus | null,
  segments: EpisodeSegments | null,
  error: unknown | null,
): AnalysisSnapshot {
  return snapshot(options, status, segments, true, error);
}

function failedError(guid: string): FlyNarwhalError {
  return new FlyNarwhalError(`analysis failed for ${guid}`, {
    path: ServerEndpoints.analysisStatus,
  });
}

function timeoutError(options: AnalysisWatchOptions): Error {
  return new Error(
    `analysis watch timed out after ${options.timeoutMs ?? 0}ms`,
  );
}

/** Resolves immediately on abort so the generator can stop between polls. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    timer = setTimeout(finish, ms);
    signal?.addEventListener('abort', finish, { once: true });
  });
}
