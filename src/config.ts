import { DEFAULT_USER_AGENT } from './constants';
import { BUILD_MODE } from './generated/build-info';
import type { WhiteboxSigner } from './whitebox';

export type SdkMode = 'dev' | 'release';

export interface SdkConfig {
  /** FlyNarwhal server origin, e.g. `https://nas.local:5365`. */
  serverBaseUrl: string;
  /** Per-client FNK2 code, required for every request. */
  authCode?: string;
  /** Full instance id, used as-is when provided. */
  instanceId?: string;
  /**
   * Third segment of a generated instance id: the application name. When
   * unset or blank, the SDK resolves the host project's nearest package.json
   * name. Ignored when `instanceId` is set.
   */
  instanceIdClient?: string;
  /** Sent as `X-Client-Version` when provided. Leave unset for legacy behavior. */
  clientVersion?: string;
  /** Explicit mode override; defaults to the build-time mode (release). */
  mode?: SdkMode;
  /** Load the white-box library from this path instead of `native/`. */
  whiteboxPath?: string;
  /** Injected signer (tests/embedding); skips white-box loading. */
  whiteboxSigner?: WhiteboxSigner;
  fetchImpl?: typeof fetch;
  userAgent?: string;
  receiveTimeoutMs?: number;
}

export interface ResolvedSdkConfig extends SdkConfig {
  serverBaseUrl: string;
  mode: SdkMode;
  userAgent: string;
  receiveTimeoutMs: number;
  fetchImpl: typeof fetch;
}

export function normalizeBaseUrl(value: string): string {
  let normalized = value.trim();
  if (!normalized) throw new Error('serverBaseUrl must not be empty');
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return normalized;
}

export function resolveConfig(config: SdkConfig): ResolvedSdkConfig {
  const mode = config.mode ?? BUILD_MODE;
  if (mode !== 'dev' && mode !== 'release') {
    throw new Error(`invalid SDK mode: ${String(mode)}`);
  }
  return {
    ...config,
    serverBaseUrl: normalizeBaseUrl(config.serverBaseUrl),
    mode,
    userAgent: config.userAgent ?? DEFAULT_USER_AGENT,
    receiveTimeoutMs: config.receiveTimeoutMs ?? 30_000,
    fetchImpl: config.fetchImpl ?? globalThis.fetch,
  };
}
