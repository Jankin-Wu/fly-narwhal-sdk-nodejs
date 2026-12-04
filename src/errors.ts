export class FlyNarwhalError extends Error {
  readonly code?: number;
  readonly httpStatus?: number;
  readonly path?: string;

  constructor(
    message: string,
    options: { code?: number; httpStatus?: number; path?: string } = {},
  ) {
    super(message);
    this.name = new.target.name;
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.path = options.path;
  }
}

export class SdkConfigError extends FlyNarwhalError {}
export class ServerUnreachableError extends FlyNarwhalError {}
export class ClientVersionTooLowError extends FlyNarwhalError {
  constructor(message: string, path?: string) {
    super(message, { code: 4001, path });
  }
}
export class AuthCodeError extends FlyNarwhalError {
  constructor(code: number, message: string, path?: string) {
    super(message, { code, path });
  }
}
export class BuildProofRequiredError extends FlyNarwhalError {
  constructor(message: string, path?: string) {
    super(message, { code: 4108, path });
  }
}
export class LegacyAuthDisabledError extends FlyNarwhalError {
  constructor(message: string, path?: string) {
    super(message, { code: 4109, path });
  }
}
export class UnsupportedAuthCodeError extends FlyNarwhalError {
  constructor(message: string) {
    super(message, { code: 4101 });
  }
}
export class WhiteboxUnavailableError extends FlyNarwhalError {}
export class WhiteboxSigningError extends FlyNarwhalError {}
export class HttpError extends FlyNarwhalError {
  constructor(message: string, httpStatus?: number, path?: string) {
    super(message, { httpStatus, path });
  }
}
