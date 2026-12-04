import { ServerEndpoints } from '../endpoints';
import { FlyNarwhalError } from '../errors';
import {
  ClientCodeInfo,
  asObject,
  clientCodeInfo,
} from '../models';
import type { Transport } from '../transport';

/** One progress event of the server self-update SSE stream. */
export interface ServerUpdateEvent {
  /** `update_status` while working, `update_start` as the final event. */
  event: string;
  data: string;
  isStarted: boolean;
}

/** FlyNarwhal `/api/**` surface: version, authorization code, generic access. */
export class ServerApi {
  constructor(private readonly transport: Transport) {}

  get instanceId(): string {
    return this.transport.instanceId;
  }

  async getVersion(): Promise<string> {
    const data = await this.transport.get(ServerEndpoints.version);
    return data === null || data === undefined ? '' : String(data);
  }

  async activate(options: {
    instanceLabel?: string;
    clientVersion?: string;
  } = {}): Promise<ClientCodeInfo> {
    const data = await this.transport.post(ServerEndpoints.clientActivate, {
      instanceId: this.transport.instanceId,
      instanceLabel: options.instanceLabel ?? '',
      clientVersion: options.clientVersion ?? '',
    });
    return clientCodeInfo(asObject(data) ?? {});
  }

  async me(): Promise<ClientCodeInfo> {
    const data = await this.transport.get(ServerEndpoints.clientMe);
    return clientCodeInfo(asObject(data) ?? {});
  }

  /**
   * Starts a server update and yields its progress events. The server restarts
   * at the end, so the stream completes after the final `update_start` event.
   * An SSE `error` event is thrown as a FlyNarwhalError.
   */
  async *startUpdate(options: {
    downloadUrl: string;
    hash?: string;
    proxyUrl?: string;
  }): AsyncGenerator<ServerUpdateEvent> {
    const events = this.transport.openSse(ServerEndpoints.updateStart, {
      method: 'POST',
      body: {
        downloadUrl: options.downloadUrl,
        ...(options.hash ? { hash: options.hash } : {}),
        ...(options.proxyUrl ? { proxyUrl: options.proxyUrl } : {}),
      },
    });
    for await (const event of events) {
      if (event.event === 'error') {
        throw new FlyNarwhalError(event.data, {
          path: ServerEndpoints.updateStart,
        });
      }
      if (event.event === 'update_status' || event.event === 'update_start') {
        yield {
          event: event.event,
          data: event.data,
          isStarted: event.event === 'update_start',
        };
      }
    }
  }

  request(
    path: string,
    options: { method?: string; query?: Record<string, unknown>; body?: unknown } = {},
  ): Promise<unknown> {
    return this.transport.request(path, options);
  }

  requestBytes(path: string, query?: Record<string, unknown>): Promise<Buffer> {
    return this.transport.requestBytes(path, { query });
  }
}
