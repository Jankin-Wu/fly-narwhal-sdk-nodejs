import {
  AuthCodeError,
  BuildProofRequiredError,
  ClientVersionTooLowError,
  FlyNarwhalError,
  HttpError,
  LegacyAuthDisabledError,
  SdkConfigError,
  ServerUnreachableError,
  UnsupportedAuthCodeError,
  WhiteboxSigningError,
  WhiteboxUnavailableError,
} from './errors';

/** Stable error categories independent of any UI language. */
export type FlyNarwhalErrorKind =
  | 'config'
  | 'network'
  | 'authCode'
  | 'clientVersion'
  | 'buildProof'
  | 'legacyAuthDisabled'
  | 'unsupportedFeature'
  | 'http'
  | 'business'
  | 'unknown';

export interface FlyNarwhalErrorInfo {
  kind: FlyNarwhalErrorKind;
  code?: number;
  httpStatus?: number;
  retryable: boolean;
  /** The server's own message, never a localized string. */
  message: string;
}

export interface ClassifyErrorOptions {
  /**
   * Feature endpoints that may answer 404 on older servers; a 404 on one of
   * these paths becomes `unsupportedFeature` instead of a generic HTTP error.
   */
  unsupportedPaths?: Iterable<string>;
}

/** Classifies an error without translating or rewriting its message. */
export function classifyFlyNarwhalError(
  error: unknown,
  options: ClassifyErrorOptions = {},
): FlyNarwhalErrorInfo {
  if (
    error instanceof ServerUnreachableError ||
    isTimeoutError(error)
  ) {
    return {
      kind: 'network',
      retryable: true,
      message: messageOf(error),
    };
  }

  if (
    error instanceof SdkConfigError ||
    error instanceof WhiteboxUnavailableError ||
    error instanceof WhiteboxSigningError
  ) {
    return {
      kind: 'config',
      retryable: false,
      message: messageOf(error),
    };
  }

  if (error instanceof ClientVersionTooLowError) {
    return info('clientVersion', error, false);
  }

  if (
    error instanceof AuthCodeError ||
    error instanceof UnsupportedAuthCodeError
  ) {
    return info('authCode', error, false);
  }

  if (error instanceof BuildProofRequiredError) {
    return info('buildProof', error, false);
  }

  if (error instanceof LegacyAuthDisabledError) {
    return info('legacyAuthDisabled', error, false);
  }

  if (error instanceof HttpError) {
    const status = error.httpStatus;
    const isUnsupported =
      status === 404 &&
      error.path !== undefined &&
      includesPath(options.unsupportedPaths, error.path);
    return {
      kind: isUnsupported ? 'unsupportedFeature' : 'http',
      code: error.code,
      httpStatus: status,
      retryable: !isUnsupported && status !== undefined && status >= 500,
      message: error.message,
    };
  }

  if (error instanceof FlyNarwhalError) {
    const code = error.code;
    if (code === 4001) return info('clientVersion', error, false);
    if (code !== undefined && code >= 4101 && code <= 4107) {
      return info('authCode', error, false);
    }
    if (code === 4108) return info('buildProof', error, false);
    if (code === 4109) return info('legacyAuthDisabled', error, false);
    if (code !== undefined) return info('business', error, false);

    const status = error.httpStatus;
    if (status !== undefined) {
      const isUnsupported =
        status === 404 &&
        error.path !== undefined &&
        includesPath(options.unsupportedPaths, error.path);
      return {
        kind: isUnsupported ? 'unsupportedFeature' : 'http',
        code: error.code,
        httpStatus: status,
        retryable: !isUnsupported && status >= 500,
        message: error.message,
      };
    }
  }

  return {
    kind: 'unknown',
    retryable: false,
    message: messageOf(error),
  };
}

function info(
  kind: FlyNarwhalErrorKind,
  error: FlyNarwhalError,
  retryable: boolean,
): FlyNarwhalErrorInfo {
  return {
    kind,
    code: error.code,
    httpStatus: error.httpStatus,
    retryable,
    message: error.message,
  };
}

function includesPath(paths: Iterable<string> | undefined, path: string): boolean {
  if (!paths) return false;
  for (const candidate of paths) {
    if (candidate === path) return true;
  }
  return false;
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'TimeoutError') return true;
  const code = (error as { code?: unknown }).code;
  return code === 'ETIMEDOUT' || code === 'ECONNREFUSED';
}

function messageOf(error: unknown): string {
  if (error instanceof FlyNarwhalError) return error.message;
  if (error instanceof Error) return error.toString();
  return String(error);
}
