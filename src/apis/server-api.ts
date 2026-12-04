import { ServerEndpoints } from '../endpoints';
import {
  ClientCodeInfo,
  asObject,
  clientCodeInfo,
} from '../models';
import type { Transport } from '../transport';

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
