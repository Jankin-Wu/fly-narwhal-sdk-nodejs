import { DEFAULT_USER_AGENT } from './constants';
import { BUILD_MODE } from './generated/build-info';
import type { WhiteboxSigner } from './whitebox';

export type SdkMode = 'dev' | 'release';

export interface SdkConfig {
  /** NAS origin used by `/v/api/v1/**`, e.g. `https://192.168.31.73:5666`. */
  baseUrl: string;
  /** FlyNarwhal server origin; defaults to `baseUrl`. */
  serverBaseUrl?: string;
  /** Per-client FNK2 code, required for `/api/**`. */
  authCode?: string;
  /** fnOS session token used by `/v/api/v1/**`. */
  token?: string;
  cookie?: string;
  instanceId?: string;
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
  onLegacyAuthStatus?: (status: number | null) => void;
  onLegacyAuthMode?: () => void;
}

export interface ResolvedSdkConfig extends SdkConfig {
  baseUrl: string;
  serverBaseUrl: string;
  mode: SdkMode;
  userAgent: string;
  receiveTimeoutMs: number;
  fetchImpl: typeof fetch;
}

export function normalizeBaseUrl(value: string): string {
  let normalized = value.trim();
  if (!normalized) throw new Error('baseUrl must not be empty');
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
    baseUrl: normalizeBaseUrl(config.baseUrl),
    serverBaseUrl: normalizeBaseUrl(config.serverBaseUrl ?? config.baseUrl),
    mode,
    userAgent: config.userAgent ?? DEFAULT_USER_AGENT,
    receiveTimeoutMs: config.receiveTimeoutMs ?? 30_000,
    fetchImpl: config.fetchImpl ?? globalThis.fetch,
  };
}
