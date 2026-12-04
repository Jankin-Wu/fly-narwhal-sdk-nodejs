import {
  decryptResponseEnvelope,
  encodeBase64UrlNoPadding,
  randomBytesBuffer,
} from './crypto';
import type { Fnk2Code } from './client-code';
import type { ResolvedSdkConfig, SdkMode } from './config';
import {
  MEDIA_API_PREFIX,
  SERVER_API_PREFIX,
  TRIM_CLIENT,
  TRIM_CLIENT_VERSION,
} from './constants';
import {
  AuthCodeError,
  BuildProofRequiredError,
  ClientVersionTooLowError,
  FlyNarwhalError,
  HttpError,
  LegacyAuthDisabledError,
  ServerUnreachableError,
  UnsupportedAuthCodeError,
} from './errors';
import {
  asInt,
  asObject,
  asString,
  isSuccessResult,
  smartAnalysisResult,
} from './models';
import { buildFnwbMessage, generateAuthx, generateFnauth, generateSignx } from './signing';
import type { WhiteboxSigner } from './whitebox';

export interface ApiResponse {
  statusCode: number;
  code: number;
  message: string;
  data: unknown;
  headers: Record<string, string>;
}

export interface SseEvent {
  event: string | null;
  data: string;
}

export type QueryMap = Record<string, unknown>;

/** Decrypted payloads are JSON text; JSON.parse also unwraps a quoted string. */
function parseDecryptedPayload(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export class Transport {
  readonly config: ResolvedSdkConfig;
  readonly mode: SdkMode;
  readonly instanceId: string;
  readonly keyx: Buffer;
  token: string;
  cookie: string;

  private readonly code: Fnk2Code | null;
  private readonly signer: WhiteboxSigner | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: {
    config: ResolvedSdkConfig;
    mode: SdkMode;
    instanceId: string;
    code: Fnk2Code | null;
    signer: WhiteboxSigner | null;
    token?: string;
    cookie?: string;
    keyx?: Buffer;
  }) {
    this.config = options.config;
    this.mode = options.mode;
    this.instanceId = options.instanceId;
    this.code = options.code;
    this.signer = options.signer;
    this.token = options.token ?? '';
    this.cookie = options.cookie ?? '';
    this.keyx = options.keyx ?? randomBytesBuffer(32);
    this.fetchImpl = options.config.fetchImpl;
  }

  get(path: string, query?: QueryMap): Promise<unknown> {
    return this.request(path, { query });
  }

  post(path: string, body?: unknown): Promise<unknown> {
    return this.request(path, { method: 'POST', body });
  }

  async request(
    path: string,
    options: { method?: string; query?: QueryMap; body?: unknown } = {},
  ): Promise<unknown> {
    const response = await this.send(path, options);
    return response.data;
  }

  async requestBytes(
    path: string,
    options: { method?: string; query?: QueryMap; body?: unknown } = {},
  ): Promise<Buffer> {
    const response = await this.send(path, { ...options, rawBytes: true });
    if (Buffer.isBuffer(response.data)) return response.data;
    throw new FlyNarwhalError('expected binary response', { path });
  }

  async *openSse(
    path: string,
    options: { method?: string; query?: QueryMap; body?: unknown } = {},
  ): AsyncGenerator<SseEvent> {
    const request = this.buildRequest(path, {
      ...options,
      accept: 'text/event-stream',
    });
    let response: Response;
    try {
      response = await this.fetchImpl(request.url, request.init);
    } catch (error) {
      throw this.networkError(error, path);
    }
    if (!response.ok) {
      const text = await response.text();
      this.throwForStatus(response.status, Buffer.from(text), path);
    }
    if (!response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let eventName: string | null = null;
    const dataLines: string[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        let line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (line === '') {
          if (eventName !== null || dataLines.length > 0) {
            yield { event: eventName, data: dataLines.join('\n') };
          }
          eventName = null;
          dataLines.length = 0;
        } else if (line.startsWith(':')) {
          // comment
        } else if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''));
        }
        index = buffer.indexOf('\n');
      }
    }
    if (eventName !== null || dataLines.length > 0) {
      yield { event: eventName, data: dataLines.join('\n') };
    }
  }

  private async send(
    path: string,
    options: {
      method?: string;
      query?: QueryMap;
      body?: unknown;
      rawBytes?: boolean;
    },
  ): Promise<ApiResponse> {
    const request = this.buildRequest(path, {
      ...options,
      accept: options.rawBytes ? '*/*' : 'application/json',
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.receiveTimeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(request.url, {
        ...request.init,
        signal: controller.signal,
      });
    } catch (error) {
      throw this.networkError(error, path);
    } finally {
      clearTimeout(timer);
    }

    const headers = collectHeaders(response.headers);
    this.noteAuthHeaders(headers);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok) {
      this.throwForStatus(response.status, bytes, path);
    }
    if (options.rawBytes) {
      return { statusCode: response.status, code: 0, message: '', data: bytes, headers };
    }
    if (bytes.length === 0) {
      return { statusCode: response.status, code: 0, message: '', data: null, headers };
    }
    const decoded = this.decodeJson(bytes, path);
    if (path.startsWith(SERVER_API_PREFIX)) {
      return await this.decodeServerEnvelope(decoded, response.status, headers, path);
    }
    if (path.startsWith(MEDIA_API_PREFIX)) {
      return this.decodeMediaEnvelope(decoded, response.status, headers, path);
    }
    return {
      statusCode: response.status,
      code: 0,
      message: '',
      data: decoded,
      headers,
    };
  }

  private buildRequest(
    path: string,
    options: {
      method?: string;
      query?: QueryMap;
      body?: unknown;
      accept: string;
    },
  ): { url: string; init: RequestInit } {
    if (!path.startsWith('/')) {
      throw new FlyNarwhalError('API path must start with "/"', { path });
    }
    const isServerApi = path.startsWith(SERVER_API_PREFIX);
    const isMediaApi = path.startsWith(MEDIA_API_PREFIX);
    if (!isServerApi && !isMediaApi) {
      throw new FlyNarwhalError(`unsupported API path: ${path}`, { path });
    }

    const bodyText = options.body === undefined ? null : JSON.stringify(options.body);
    const base = isServerApi ? this.config.serverBaseUrl : this.config.baseUrl;
    const url = new URL(`${base}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value === null || value === undefined) continue;
        url.searchParams.set(key, String(value));
      }
    }

    const headers: Record<string, string> = {
      Accept: options.accept,
      'User-Agent': this.config.userAgent,
    };
    if (bodyText !== null) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }
    if (isServerApi) {
      Object.assign(
        headers,
        this.serverHeaders(path, options.method ?? 'GET', options.query, bodyText),
      );
    } else {
      Object.assign(headers, this.mediaHeaders(path, options.query, bodyText));
    }

    return {
      url: url.toString(),
      init: {
        method: (options.method ?? 'GET').toUpperCase(),
        headers,
        ...(bodyText !== null ? { body: bodyText } : {}),
      },
    };
  }

  private serverHeaders(
    path: string,
    method: string,
    query: QueryMap | undefined,
    bodyText: string | null,
  ): Record<string, string> {
    if (!this.code) {
      throw new UnsupportedAuthCodeError(
        'an FNK2 authorization code (FNK2_) is required for /api/** requests',
      );
    }
    const fnauth = generateFnauth({
      method,
      url: path,
      keyIdHex: this.code.keyIdHex,
      signKey: this.code.signKey,
      instanceId: this.instanceId,
      query,
      bodyText,
    });
    const headers: Record<string, string> = {
      Fnauth: fnauth.header,
      'X-Fn-Instance-Id': this.instanceId,
      Keyx: encodeBase64UrlNoPadding(this.keyx),
    };
    if (this.signer) {
      const message = buildFnwbMessage({
        method,
        url: path,
        ts: fnauth.ts,
        nonce: fnauth.nonce,
        dataJsonMd5: fnauth.dataJsonMd5,
        instanceId: this.instanceId,
        fnauthSig: fnauth.sig,
      });
      headers.Fnwb = `v=2&sig=${this.signer.sign(message)}`;
    }
    if (this.config.clientVersion) {
      headers['X-Client-Version'] = this.config.clientVersion;
    }
    if (this.token) headers.Authorization = this.token;
    if (this.cookie) headers.Cookie = this.cookie;
    return headers;
  }

  private mediaHeaders(
    path: string,
    query: QueryMap | undefined,
    bodyText: string | null,
  ): Record<string, string> {
    const authx = generateAuthx(path, { query, bodyText });
    const headers: Record<string, string> = {
      Authx: authx.header,
      'x-trim-client': TRIM_CLIENT,
      'x-trim-client-version': TRIM_CLIENT_VERSION,
    };
    const authCode = (this.config.authCode ?? '').trim();
    if (authCode) {
      headers.Signx = generateSignx({
        path,
        authx,
        authCode,
        query,
        bodyText,
      });
    }
    if (this.token) headers.Authorization = this.token;
    if (this.cookie) headers.Cookie = this.cookie;
    return headers;
  }

  private async decodeServerEnvelope(
    decoded: unknown,
    status: number,
    headers: Record<string, string>,
    path: string,
  ): Promise<ApiResponse> {
    const json = asObject(decoded);
    if (!json) {
      throw new HttpError('unexpected /api response shape', status, path);
    }
    const result = smartAnalysisResult(json);
    if (!isSuccessResult(result)) {
      this.throwForCode(result.code, result.msg, path);
    }
    let data = result.data;
    if (result.encrypted === true && typeof data === 'string') {
      if (!this.code) {
        throw new FlyNarwhalError('encrypted response without an FNK2 code', {
          path,
        });
      }
      data = parseDecryptedPayload(
        decryptResponseEnvelope(data, this.code.signKey, this.keyx),
      );
    }
    return {
      statusCode: status,
      code: result.code,
      message: result.msg,
      data,
      headers,
    };
  }

  private decodeMediaEnvelope(
    decoded: unknown,
    status: number,
    headers: Record<string, string>,
    path: string,
  ): ApiResponse {
    const json = asObject(decoded);
    if (!json) {
      return { statusCode: status, code: 0, message: '', data: decoded, headers };
    }
    const code = asInt(json.code);
    const message = asString(json.msg);
    if (code !== 0) {
      this.throwForCode(code, message, path);
    }
    return {
      statusCode: status,
      code,
      message,
      data: json.data ?? null,
      headers,
    };
  }

  private decodeJson(bytes: Buffer, path: string): unknown {
    try {
      return JSON.parse(bytes.toString('utf8'));
    } catch {
      throw new HttpError('response is not valid JSON', undefined, path);
    }
  }

  private throwForStatus(status: number, bytes: Buffer, path: string): never {
    if (bytes.length > 0) {
      try {
        const decoded = JSON.parse(bytes.toString('utf8'));
        const json = asObject(decoded);
        if (json && typeof json.code === 'number') {
          this.throwForCode(asInt(json.code), asString(json.msg ?? json.message), path);
        }
      } catch (error) {
        if (error instanceof FlyNarwhalError) throw error;
      }
    }
    throw new HttpError(`HTTP ${status}`, status, path);
  }

  private throwForCode(code: number, message: string, path: string): never {
    const resolved = message || 'request failed';
    if (code === 4001) throw new ClientVersionTooLowError(resolved, path);
    if (code >= 4101 && code <= 4107) throw new AuthCodeError(code, resolved, path);
    if (code === 4108) throw new BuildProofRequiredError(resolved, path);
    if (code === 4109) throw new LegacyAuthDisabledError(resolved, path);
    throw new FlyNarwhalError(resolved, { code, path });
  }

  private noteAuthHeaders(headers: Record<string, string>): void {
    if (headers['x-fn-auth-mode'] === 'legacy') {
      this.config.onLegacyAuthMode?.();
    }
    const status = headers['x-fn-auth-status'];
    if (status !== undefined) {
      const parsed = Number.parseInt(status, 10);
      this.config.onLegacyAuthStatus?.(Number.isNaN(parsed) ? null : parsed);
    }
  }

  private networkError(error: unknown, path: string): ServerUnreachableError {
    const detail = error instanceof Error ? error.message : String(error);
    return new ServerUnreachableError(`server unreachable: ${detail}`, { path });
  }
}

function collectHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
}
