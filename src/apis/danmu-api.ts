import { ServerEndpoints } from '../endpoints';
import { FlyNarwhalError } from '../errors';
import {
  Danmaku,
  DanmakuQuery,
  DanmuAccount,
  DanmuDandanConfig,
  DanmuFallbackServer,
  DanmuProbeResult,
  DanmuSourceConfig,
  asBool,
  asDouble,
  asInt,
  asObject,
  asString,
  danmakuQueryParams,
  danmuAccountJson,
  danmuDandanConfigJson,
  danmuFallbackServerJson,
  danmuProbeResult,
  danmuSourceConfig,
} from '../models';
import type { SseEvent, Transport } from '../transport';

export const DANMAKU_WHOLE_WORK_KEY = 'default';

export class DanmuApi {
  constructor(private readonly transport: Transport) {}

  /** Connects, waits for the first `danmu` event and parses it. */
  async getDanmaku(query: DanmakuQuery): Promise<Record<string, Danmaku[]>> {
    const events = this.transport.openSse(ServerEndpoints.danmaku, {
      query: danmakuQueryParams(query),
    });
    for await (const event of events) {
      if (event.event === 'error') {
        throw new FlyNarwhalError(`danmaku stream error: ${event.data}`, {
          path: ServerEndpoints.danmaku,
        });
      }
      if (event.event === 'danmu') {
        return this.parsePayload(event.data);
      }
    }
    return {};
  }

  /** Raw SSE events for callers that want to drive reconnects themselves. */
  openStream(query: DanmakuQuery): AsyncGenerator<SseEvent> {
    return this.transport.openSse(ServerEndpoints.danmaku, {
      query: danmakuQueryParams(query),
    });
  }

  /** Reads the runtime-editable danmu source configuration. */
  async getSourceConfig(): Promise<DanmuSourceConfig> {
    const data = await this.transport.get(ServerEndpoints.danmuSourceConfig);
    return danmuSourceConfig(asObject(data) ?? {});
  }

  async saveDandanRelay(config: DanmuDandanConfig): Promise<void> {
    await this.transport.post(
      ServerEndpoints.danmuSourceConfigDandan,
      danmuDandanConfigJson(config),
    );
  }

  /** Inserts (no id) or updates (with id) one fallback server. */
  async saveFallbackServer(server: DanmuFallbackServer): Promise<void> {
    await this.transport.post(
      ServerEndpoints.danmuSourceConfigFallback,
      danmuFallbackServerJson(server),
    );
  }

  async deleteFallbackServer(id: number): Promise<void> {
    await this.transport.request(
      `${ServerEndpoints.danmuSourceConfigFallback}/${id}`,
      { method: 'DELETE' },
    );
  }

  /** Upserts the dandanplay open-network credentials and their enable switch. */
  async saveDandanAccount(account: DanmuAccount): Promise<void> {
    await this.transport.post(
      ServerEndpoints.danmuSourceConfigDandanAccount,
      danmuAccountJson(account),
    );
  }

  async setDandanPreferred(options: { officialPreferred: boolean }): Promise<void> {
    await this.transport.post(
      ServerEndpoints.danmuSourceConfigDandanPreferred,
      { official_preferred: options.officialPreferred },
    );
  }

  /** Probes the official open API; the signature is computed server-side. */
  async testDandanAccount(account: DanmuAccount): Promise<DanmuProbeResult> {
    const data = await this.transport.post(
      ServerEndpoints.danmuSourceConfigDandanAccountTest,
      danmuAccountJson(account),
    );
    return danmuProbeResult(asObject(data) ?? {});
  }

  private parsePayload(data: string): Record<string, Danmaku[]> {
    const decoded: unknown = JSON.parse(data);
    if (Array.isArray(decoded)) {
      return { [DANMAKU_WHOLE_WORK_KEY]: parseList(decoded) };
    }
    const json = asObject(decoded);
    if (!json) return {};
    const result: Record<string, Danmaku[]> = {};
    for (const [key, value] of Object.entries(json)) {
      result[key] = parseList(Array.isArray(value) ? value : []);
    }
    return result;
  }
}

function parseList(items: unknown[]): Danmaku[] {
  const result: Danmaku[] = [];
  for (const item of items) {
    const json = asObject(item);
    if (!json) continue;
    result.push({
      text: asString(json.text),
      time: asDouble(json.time),
      color: asString(json.color, '#FFFFFF'),
      border: asBool(json.border),
      mode: asInt(json.mode),
    });
  }
  return result;
}
