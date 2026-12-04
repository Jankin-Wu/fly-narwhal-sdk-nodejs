import { MediaEndpoints } from '../endpoints';
import {
  ItemDetail,
  ItemListPage,
  ItemListQuery,
  LoginResponse,
  MediaDb,
  MediaItem,
  PlayDetail,
  PlayInfo,
  PlayPlayRequest,
  PlayRecordRequest,
  PlayVideoResponse,
  StreamInfo,
  StreamList,
  StreamRequest,
  UserInfo,
  asInt,
  asObject,
  asObjectList,
  asString,
  itemDetail,
  itemListPage,
  itemListQueryJson,
  mediaItem,
  playDetail,
  playInfo,
  playPlayRequestJson,
  playRecordRequestJson,
  playVideoResponse,
  streamInfo as parseStreamInfo,
  streamList as parseStreamList,
  userInfo as parseUserInfo,
} from '../models';
import type { Transport } from '../transport';

/** fnOS media API wrappers (`/v/api/v1/**`). */
export class MediaApi {
  constructor(private readonly transport: Transport) {}

  get token(): string {
    return this.transport.token;
  }

  async login(options: {
    username: string;
    password: string;
    appName?: string;
  }): Promise<LoginResponse> {
    const data = await this.transport.post(MediaEndpoints.login, {
      username: options.username,
      password: options.password,
      app_name: options.appName ?? 'trimemedia-web',
    });
    const json = asObject(data) ?? {};
    const response: LoginResponse = { token: asString(json.token), raw: json };
    this.transport.token = response.token;
    this.transport.cookie = mergeCookie(
      this.transport.cookie,
      `Trim-MC-token=${response.token}`,
    );
    return response;
  }

  async logout(): Promise<void> {
    await this.transport.post(MediaEndpoints.logout);
    this.transport.token = '';
    this.transport.cookie = removeCookie(this.transport.cookie, 'Trim-MC-token');
  }

  async userInfo(): Promise<UserInfo> {
    const data = await this.transport.get(MediaEndpoints.userInfo);
    return parseUserInfo(asObject(data) ?? {});
  }

  async mediaDbList(): Promise<MediaDb[]> {
    const data = await this.transport.get(MediaEndpoints.mediaDbList);
    return asObjectList(data).map((json) => ({
      guid: asString(json.guid),
      title: asString(json.title),
      posters: Array.isArray(json.posters) ? json.posters.map(String) : [],
      category: asString(json.category),
      viewType: asInt(json.view_type),
      raw: json,
    }));
  }

  async mediaDbSum(): Promise<Record<string, number>> {
    const data = await this.transport.get(MediaEndpoints.mediaDbSum);
    const json = asObject(data);
    if (!json) return {};
    return Object.fromEntries(Object.entries(json).map(([key, value]) => [key, asInt(value)]));
  }

  async playList(): Promise<PlayDetail[]> {
    const data = await this.transport.get(MediaEndpoints.playList);
    return asObjectList(data).map(playDetail);
  }

  async itemList(query: ItemListQuery): Promise<ItemListPage> {
    const data = await this.transport.post(MediaEndpoints.itemList, itemListQueryJson(query));
    return itemListPage(asObject(data) ?? {});
  }

  async favoriteList(query: ItemListQuery): Promise<ItemListPage> {
    const data = await this.transport.post(
      MediaEndpoints.favoriteList,
      itemListQueryJson(query),
    );
    return itemListPage(asObject(data) ?? {});
  }

  async itemDetail(guid: string): Promise<ItemDetail> {
    const data = await this.transport.get(MediaEndpoints.itemDetail(guid));
    return itemDetail(asObject(data) ?? {});
  }

  async search(query: string): Promise<MediaItem[]> {
    const data = await this.transport.get(MediaEndpoints.searchList, { q: query });
    return asObjectList(data).map(mediaItem);
  }

  async playInfo(options: {
    itemGuid: string;
    mediaGuid?: string;
  }): Promise<PlayInfo | null> {
    const data = await this.transport.post(MediaEndpoints.playInfo, {
      item_guid: options.itemGuid,
      ...(options.mediaGuid ? { media_guid: options.mediaGuid } : {}),
    });
    const json = asObject(data);
    return json ? playInfo(json) : null;
  }

  async streamList(guid: string): Promise<StreamList | null> {
    const data = await this.transport.get(MediaEndpoints.streamList(guid));
    const json = asObject(data);
    return json ? parseStreamList(json) : null;
  }

  async streamInfo(request: StreamRequest): Promise<StreamInfo> {
    const data = await this.transport.post(MediaEndpoints.stream, {
      media_guid: request.mediaGuid,
      ...(request.ip ? { ip: request.ip } : {}),
      level: request.level ?? 0,
      ...(request.header ? { header: request.header } : {}),
    });
    return parseStreamInfo(asObject(data) ?? {});
  }

  async playVideo(request: PlayPlayRequest): Promise<PlayVideoResponse> {
    const data = await this.transport.post(
      MediaEndpoints.playPlay,
      playPlayRequestJson(request),
    );
    return playVideoResponse(asObject(data) ?? {});
  }

  async playRecord(request: PlayRecordRequest): Promise<void> {
    await this.transport.post(
      MediaEndpoints.playRecord,
      playRecordRequestJson(request),
    );
  }

  async setFavorite(itemGuid: string, favorite: boolean): Promise<void> {
    await this.transport.request(MediaEndpoints.favorite, {
      method: favorite ? 'PUT' : 'DELETE',
      body: { item_guid: itemGuid },
    });
  }

  async setWatched(itemGuid: string, watched: boolean): Promise<void> {
    await this.transport.request(MediaEndpoints.watched, {
      method: watched ? 'POST' : 'DELETE',
      body: { item_guid: itemGuid },
    });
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

function mergeCookie(existing: string, addition: string): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const raw of `${existing}; ${addition}`.split(';')) {
    const part = raw.trim();
    if (!part) continue;
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim().toLowerCase();
    if (seen.has(name)) continue;
    seen.add(name);
    parts.push(part);
  }
  return parts.join('; ');
}

function removeCookie(existing: string, name: string): string {
  const target = name.toLowerCase();
  return existing
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      const separator = part.indexOf('=');
      if (separator <= 0) return false;
      return part.slice(0, separator).trim().toLowerCase() !== target;
    })
    .join('; ');
}
