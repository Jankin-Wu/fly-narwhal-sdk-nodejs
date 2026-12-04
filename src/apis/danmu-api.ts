import { ServerEndpoints } from '../endpoints';
import { FlyNarwhalError } from '../errors';
import {
  Danmaku,
  DanmakuQuery,
  asBool,
  asDouble,
  asInt,
  asObject,
  asString,
  danmakuQueryParams,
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
