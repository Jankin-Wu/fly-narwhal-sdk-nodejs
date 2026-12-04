/** Typed models for both API families. Unknown fields are kept in `raw`. */

export type JsonObject = Record<string, unknown>;

export function asObject(value: unknown): JsonObject | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

export function asObjectList(value: unknown): JsonObject[] {
  if (!Array.isArray(value)) return [];
  return value.map(asObject).filter((item): item is JsonObject => item !== null);
}

export function asString(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}

export function asNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export function asInt(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

export function asDouble(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

export function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return fallback;
}

export function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

export interface SmartAnalysisResult {
  code: number;
  msg: string;
  data: unknown;
  success: boolean | null;
  encrypted: boolean | null;
}

export function smartAnalysisResult(json: JsonObject): SmartAnalysisResult {
  return {
    code: asInt(json.code),
    msg: asString(json.msg),
    data: json.data ?? null,
    success: typeof json.success === 'boolean' ? json.success : null,
    encrypted: typeof json.encrypted === 'boolean' ? json.encrypted : null,
  };
}

export function isSuccessResult(result: SmartAnalysisResult): boolean {
  return result.success === true || result.code === 0 || (result.code >= 200 && result.code <= 299);
}

export interface ClientCodeInfo {
  name: string;
  expireTime: number | null;
  permanent: boolean;
  status: string;
  scope: string;
  boundInstanceId: string | null;
  boundInstanceLabel: string | null;
  serverTime: number;
  raw: JsonObject;
}

export function clientCodeInfo(json: JsonObject): ClientCodeInfo {
  return {
    name: asString(json.name),
    expireTime: json.expireTime === null || json.expireTime === undefined ? null : asInt(json.expireTime),
    permanent: asBool(json.permanent),
    status: asString(json.status, 'ACTIVE'),
    scope: asString(json.scope, 'READ_WRITE'),
    boundInstanceId: asNullableString(json.boundInstanceId),
    boundInstanceLabel: asNullableString(json.boundInstanceLabel),
    serverTime: asInt(json.serverTime),
    raw: json,
  };
}

export interface LoginResponse {
  token: string;
  raw: JsonObject;
}

export interface UserInfo {
  guid: string;
  username: string;
  isAdmin: number;
  raw: JsonObject;
}

export function userInfo(json: JsonObject): UserInfo {
  return {
    guid: asString(json.guid),
    username: asString(json.username),
    isAdmin: asInt(json.is_admin),
    raw: json,
  };
}

export type AnalysisStatus =
  | 'PREPARING'
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'PARTIAL_SUCCESS'
  | 'COMPLETED'
  | 'FAILED';

const ANALYSIS_STATUSES: AnalysisStatus[] = [
  'PREPARING',
  'PENDING',
  'IN_PROGRESS',
  'PARTIAL_SUCCESS',
  'COMPLETED',
  'FAILED',
];

export function analysisStatus(value: unknown): AnalysisStatus {
  const text = asString(value);
  if (!ANALYSIS_STATUSES.includes(text as AnalysisStatus)) {
    throw new Error(`Unknown analysis status: ${text}`);
  }
  return text as AnalysisStatus;
}

export interface EpisodeSegment {
  start: number;
  end: number;
  valid: boolean;
  raw: JsonObject;
}

export interface EpisodeSegments {
  intro: EpisodeSegment | null;
  credits: EpisodeSegment | null;
  recap: EpisodeSegment | null;
  preview: EpisodeSegment | null;
  commercials: EpisodeSegment[];
  raw: JsonObject;
}

function episodeSegment(value: unknown): EpisodeSegment | null {
  const json = asObject(value);
  if (!json) return null;
  return {
    start: asDouble(json.start),
    end: asDouble(json.end),
    valid: asBool(json.valid),
    raw: json,
  };
}

export function episodeSegments(json: JsonObject): EpisodeSegments {
  const rawCommercials = json.commercials ?? json.commercial;
  const commercials: EpisodeSegment[] = [];
  if (Array.isArray(rawCommercials)) {
    for (const item of rawCommercials) {
      const segment = episodeSegment(item);
      if (segment) commercials.push(segment);
    }
  } else {
    const single = episodeSegment(rawCommercials);
    if (single) commercials.push(single);
  }
  return {
    intro: episodeSegment(json.intro),
    credits: episodeSegment(json.credits),
    recap: episodeSegment(json.recap),
    preview: episodeSegment(json.preview),
    commercials,
    raw: json,
  };
}

export interface HardwareAccelerationDevice {
  id: string;
  name: string;
  vendor: string;
  discrete: boolean;
  available: boolean;
  methods: string[];
  preferredMethod: string;
  reason: string;
  raw: JsonObject;
}

export interface HardwareAccelerationInfo {
  resolvedGpu: string;
  devices: HardwareAccelerationDevice[];
  raw: JsonObject;
}

export function hardwareAccelerationInfo(json: JsonObject): HardwareAccelerationInfo {
  return {
    resolvedGpu: asString(json.resolvedGpu, 'none'),
    devices: asObjectList(json.devices).map((device) => ({
      id: asString(device.id),
      name: asString(device.name),
      vendor: asString(device.vendor),
      discrete: asBool(device.discrete),
      available: asBool(device.available),
      methods: asStringList(device.methods),
      preferredMethod: asString(device.preferredMethod),
      reason: asString(device.reason),
      raw: device,
    })),
    raw: json,
  };
}

export interface SmartSkipConfig {
  scanIntroduction: boolean;
  scanCredits: boolean;
  scanRecap: boolean;
  scanPreview: boolean;
  scanCommercial: boolean;
  analysisPercent: number;
  analysisLengthLimit: number;
  minimumIntroDuration: number;
  maximumIntroDuration: number;
  minimumCreditsDuration: number;
  maximumCreditsDuration: number;
  maximumMovieCreditsDuration: number;
  minimumRecapDuration: number;
  maximumRecapDuration: number;
  minimumPreviewDuration: number;
  maximumPreviewDuration: number;
  minimumCommercialDuration: number;
  maximumCommercialDuration: number;
  adjustIntroBasedOnChapters: boolean;
  adjustIntroBasedOnSilence: boolean;
  silenceDetectionMaximumNoise: number;
  silenceDetectionMinimumDuration: number;
  introEndOffset: number;
  introStartOffset: number;
  creditsEndOffset: number;
  chapterAnalyzerIntroductionPattern: string;
  chapterAnalyzerEndCreditsPattern: string;
  chapterAnalyzerRecapPattern: string;
  chapterAnalyzerPreviewPattern: string;
  chapterAnalyzerCommercialPattern: string;
  preferChromaprint: boolean;
  maximumFingerprintPointDifferences: number;
  maximumTimeSkip: number;
  useAlternativeBlackFrameAnalyzer: boolean;
  blackFrameMinimumPercentage: number;
  blackFrameThreshold: number;
  animeDetection: boolean;
  hwAccel: string;
  hwAccelEnabled: boolean;
  hwAccelCpuFallback: boolean;
  raw: JsonObject;
}

export function smartSkipConfig(json: JsonObject): SmartSkipConfig {
  return {
    scanIntroduction: asBool(json.scanIntroduction, true),
    scanCredits: asBool(json.scanCredits, true),
    scanRecap: asBool(json.scanRecap, true),
    scanPreview: asBool(json.scanPreview, true),
    scanCommercial: asBool(json.scanCommercial),
    analysisPercent: asInt(json.analysisPercent, 25),
    analysisLengthLimit: asInt(json.analysisLengthLimit, 10),
    minimumIntroDuration: asInt(json.minimumIntroDuration, 15),
    maximumIntroDuration: asInt(json.maximumIntroDuration, 120),
    minimumCreditsDuration: asInt(json.minimumCreditsDuration, 15),
    maximumCreditsDuration: asInt(json.maximumCreditsDuration, 450),
    maximumMovieCreditsDuration: asInt(json.maximumMovieCreditsDuration, 900),
    minimumRecapDuration: asInt(json.minimumRecapDuration, 15),
    maximumRecapDuration: asInt(json.maximumRecapDuration, 120),
    minimumPreviewDuration: asInt(json.minimumPreviewDuration, 15),
    maximumPreviewDuration: asInt(json.maximumPreviewDuration, 120),
    minimumCommercialDuration: asInt(json.minimumCommercialDuration, 15),
    maximumCommercialDuration: asInt(json.maximumCommercialDuration, 120),
    adjustIntroBasedOnChapters: asBool(json.adjustIntroBasedOnChapters, true),
    adjustIntroBasedOnSilence: asBool(json.adjustIntroBasedOnSilence, true),
    silenceDetectionMaximumNoise: asInt(json.silenceDetectionMaximumNoise, -50),
    silenceDetectionMinimumDuration: asDouble(json.silenceDetectionMinimumDuration, 0.33),
    introEndOffset: asInt(json.introEndOffset),
    introStartOffset: asInt(json.introStartOffset),
    creditsEndOffset: asInt(json.creditsEndOffset),
    chapterAnalyzerIntroductionPattern: asString(json.chapterAnalyzerIntroductionPattern),
    chapterAnalyzerEndCreditsPattern: asString(json.chapterAnalyzerEndCreditsPattern),
    chapterAnalyzerRecapPattern: asString(json.chapterAnalyzerRecapPattern),
    chapterAnalyzerPreviewPattern: asString(json.chapterAnalyzerPreviewPattern),
    chapterAnalyzerCommercialPattern: asString(json.chapterAnalyzerCommercialPattern),
    preferChromaprint: asBool(json.preferChromaprint),
    maximumFingerprintPointDifferences: asInt(json.maximumFingerprintPointDifferences, 6),
    maximumTimeSkip: asDouble(json.maximumTimeSkip, 3.5),
    useAlternativeBlackFrameAnalyzer: asBool(json.useAlternativeBlackFrameAnalyzer),
    blackFrameMinimumPercentage: asInt(json.blackFrameMinimumPercentage, 85),
    blackFrameThreshold: asInt(json.blackFrameThreshold, 28),
    animeDetection: asBool(json.animeDetection),
    hwAccel: asString(json.hwAccel, 'auto'),
    hwAccelEnabled: asBool(json.hwAccelEnabled, true),
    hwAccelCpuFallback: asBool(json.hwAccelCpuFallback, true),
    raw: json,
  };
}

export interface QueuedEpisode {
  guid: string;
  filePath: string;
  episodeNumber: number;
  seasonNumber: number;
}

export interface AnalyzeRequest {
  seasonGuid: string;
  seasonPath: string;
  episodes: QueuedEpisode[];
  tvTitle: string;
  seasonNumber: number;
  userGuid?: string;
}

export function analyzeRequestJson(request: AnalyzeRequest): JsonObject {
  return {
    season_guid: request.seasonGuid,
    season_path: request.seasonPath,
    episodes: request.episodes.map((episode) => ({
      guid: episode.guid,
      file_path: episode.filePath,
      episode_number: episode.episodeNumber,
      season_number: episode.seasonNumber,
    })),
    tv_title: request.tvTitle,
    season_number: request.seasonNumber,
    ...(request.userGuid ? { user_guid: request.userGuid } : {}),
  };
}

export interface UpdateSeasonStatusRequest {
  seasonGuids: string[];
  status: string;
}

export interface MediaDb {
  guid: string;
  title: string;
  posters: string[];
  category: string;
  viewType: number;
  raw: JsonObject;
}

export interface MediaStreamInfo {
  resolutions: string[];
  audioType: string | null;
  colorRangeType: string | null;
  raw: JsonObject;
}

export interface MediaItem {
  guid: string;
  title: string;
  type: string | null;
  poster: string | null;
  posterList: string[];
  isFavorite: number;
  watched: number | null;
  voteAverage: string | null;
  mediaStream: MediaStreamInfo | null;
  releaseDate: string | null;
  seasonNumber: number;
  episodeNumber: number;
  firstAirDate: string | null;
  lastAirDate: string | null;
  numberOfSeasons: number | null;
  numberOfEpisodes: number | null;
  status: string | null;
  overview: string | null;
  ancestorGuid: string | null;
  ancestorName: string | null;
  ancestorCategory: string | null;
  duration: number | null;
  genres: string[];
  raw: JsonObject;
}

function mediaStreamInfo(value: unknown): MediaStreamInfo | null {
  const json = asObject(value);
  if (!json) return null;
  const rawRange = json.color_range_type;
  return {
    resolutions: asStringList(json.resolutions),
    audioType: asNullableString(json.audio_type),
    colorRangeType: Array.isArray(rawRange)
      ? asNullableString(rawRange[0])
      : asNullableString(rawRange),
    raw: json,
  };
}

export function mediaItem(json: JsonObject): MediaItem {
  return {
    guid: asString(json.guid),
    title: asString(json.title),
    type: asNullableString(json.type),
    poster: asNullableString(json.poster),
    posterList: asStringList(json.poster_list),
    isFavorite: asInt(json.is_favorite),
    watched: json.watched === null || json.watched === undefined ? null : asInt(json.watched),
    voteAverage: asNullableString(json.vote_average),
    mediaStream: mediaStreamInfo(json.media_stream),
    releaseDate: asNullableString(json.release_date),
    seasonNumber: asInt(json.season_number),
    episodeNumber: asInt(json.episode_number),
    firstAirDate: asNullableString(json.first_air_date),
    lastAirDate: asNullableString(json.last_air_date),
    numberOfSeasons:
      json.number_of_seasons === null || json.number_of_seasons === undefined
        ? null
        : asInt(json.number_of_seasons),
    numberOfEpisodes:
      json.number_of_episodes === null || json.number_of_episodes === undefined
        ? null
        : asInt(json.number_of_episodes),
    status: asNullableString(json.status),
    overview: asNullableString(json.overview),
    ancestorGuid: asNullableString(json.ancestor_guid),
    ancestorName: asNullableString(json.ancestor_name),
    ancestorCategory: asNullableString(json.ancestor_category),
    duration: json.duration === null || json.duration === undefined ? null : asInt(json.duration),
    genres: asStringList(json.genres),
    raw: json,
  };
}

export interface JumpItem {
  fvGuid: string;
  baseName: string;
  raw: JsonObject;
}

export interface ItemListPage {
  list: MediaItem[];
  total: number;
  mediaDbName: string | null;
  jumpList: JumpItem[];
  raw: JsonObject;
}

export function itemListPage(json: JsonObject): ItemListPage {
  return {
    list: asObjectList(json.list).map(mediaItem),
    total: asInt(json.total),
    mediaDbName: asNullableString(json.mdb_name),
    jumpList: asObjectList(json.jump_list).map((item) => ({
      fvGuid: asString(item.fv_guid),
      baseName: asString(item.base_name),
      raw: item,
    })),
    raw: json,
  };
}

export interface ItemListQuery {
  ancestorGuid?: string;
  parentGuid?: string;
  excludeGroupedVideo?: number;
  page?: number;
  pageSize?: number;
  sortColumn?: string;
  sortType?: string;
  tags?: JsonObject;
}

export function itemListQueryJson(query: ItemListQuery): JsonObject {
  return {
    ...(query.ancestorGuid ? { ancestor_guid: query.ancestorGuid } : {}),
    ...(query.parentGuid ? { parent_guid: query.parentGuid } : {}),
    exclude_grouped_video: query.excludeGroupedVideo ?? 1,
    page: query.page ?? 1,
    page_size: query.pageSize ?? 50,
    sort_column: query.sortColumn ?? 'create_time',
    sort_type: query.sortType ?? 'DESC',
    ...(query.tags ? { tags: query.tags } : {}),
  };
}

export interface PlayDetail {
  guid: string;
  title: string;
  type: string | null;
  poster: string | null;
  isFavorite: number;
  watched: number;
  voteAverage: string | null;
  seasonNumber: number;
  episodeNumber: number;
  tvTitle: string | null;
  duration: number | null;
  ts: number | null;
  status: string | null;
  parentGuid: string | null;
  raw: JsonObject;
}

export function playDetail(json: JsonObject): PlayDetail {
  return {
    guid: asString(json.guid),
    title: asString(json.title),
    type: asNullableString(json.type),
    poster: asNullableString(json.poster),
    isFavorite: asInt(json.is_favorite),
    watched: asInt(json.watched),
    voteAverage: asNullableString(json.vote_average),
    seasonNumber: asInt(json.season_number),
    episodeNumber: asInt(json.episode_number),
    tvTitle: asNullableString(json.tv_title),
    duration: json.duration === null || json.duration === undefined ? null : asInt(json.duration),
    ts: json.ts === null || json.ts === undefined ? null : asInt(json.ts),
    status: asNullableString(json.status),
    parentGuid: asNullableString(json.parent_guid),
    raw: json,
  };
}

export interface FileInfo {
  guid: string;
  path: string;
  fileName: string;
  size: number;
  canPlay: number;
  playError: string;
  raw: JsonObject;
}

export interface VideoStream {
  mediaGuid: string;
  title: string;
  guid: string;
  resolutionType: string;
  colorRangeType: string;
  codecName: string;
  codecType: string;
  index: number;
  width: number;
  height: number;
  duration: number;
  bps: number;
  progressive: number;
  ext1: number;
  isBluray: boolean;
  raw: JsonObject;
}

export interface AudioStream {
  mediaGuid: string;
  title: string;
  guid: string;
  audioType: string;
  codecName: string;
  codecType: string;
  language: string;
  channels: number;
  sampleRate: string;
  isDefault: number;
  channelLayout: string;
  index: number;
  isFake: boolean;
  raw: JsonObject;
}

export interface SubtitleStream {
  mediaGuid: string;
  title: string;
  guid: string;
  codecName: string;
  language: string;
  forced: number;
  index: number;
  isDefault: number;
  isExternal: number;
  format: string;
  isBitmap: number;
  raw: JsonObject;
}

export function fileInfo(json: JsonObject): FileInfo {
  return {
    guid: asString(json.guid),
    path: asString(json.path),
    fileName: asString(json.file_name),
    size: asInt(json.size),
    canPlay: asInt(json.can_play),
    playError: asString(json.play_error),
    raw: json,
  };
}

export function videoStream(json: JsonObject): VideoStream {
  return {
    mediaGuid: asString(json.media_guid),
    title: asString(json.title),
    guid: asString(json.guid),
    resolutionType: asString(json.resolution_type),
    colorRangeType: asString(json.color_range_type),
    codecName: asString(json.codec_name),
    codecType: asString(json.codec_type),
    index: asInt(json.index),
    width: asInt(json.width),
    height: asInt(json.height),
    duration: asInt(json.duration),
    bps: asInt(json.bps),
    progressive: asInt(json.progressive),
    ext1: asInt(json.ext1),
    isBluray: asBool(json.is_bluray),
    raw: json,
  };
}

export function audioStream(json: JsonObject): AudioStream {
  return {
    mediaGuid: asString(json.media_guid),
    title: asString(json.title),
    guid: asString(json.guid),
    audioType: asString(json.audio_type),
    codecName: asString(json.codec_name),
    codecType: asString(json.codec_type),
    language: asString(json.language),
    channels: asInt(json.channels),
    sampleRate: asString(json.sample_rate),
    isDefault: asInt(json.is_default),
    channelLayout: asString(json.channel_layout),
    index: asInt(json.index),
    isFake: asBool(json.is_fake),
    raw: json,
  };
}

export function subtitleStream(json: JsonObject): SubtitleStream {
  return {
    mediaGuid: asString(json.media_guid),
    title: asString(json.title),
    guid: asString(json.guid),
    codecName: asString(json.codec_name),
    language: asString(json.language),
    forced: asInt(json.forced),
    index: asInt(json.index),
    isDefault: asInt(json.is_default),
    isExternal: asInt(json.is_external),
    format: asString(json.format),
    isBitmap: asInt(json.is_bitmap),
    raw: json,
  };
}

export interface StreamList {
  files: FileInfo[];
  videoStreams: VideoStream[];
  audioStreams: AudioStream[];
  subtitleStreams: SubtitleStream[];
  raw: JsonObject;
}

export interface Quality {
  bitrate: number;
  resolution: string;
  progressive: boolean;
  isM3u8: boolean;
  raw: JsonObject;
}

export interface DirectLinkQuality {
  bitrate: number;
  resolution: string;
  progressive: boolean;
  url: string;
  isM3u8: boolean;
  expiredAt: number;
  raw: JsonObject;
}

export interface CloudStorageInfo {
  cloudStorageType: number | null;
  cloudNickName: string | null;
  valid: boolean | null;
  disabled: boolean | null;
  isVip: boolean | null;
  raw: JsonObject;
}

export interface StreamInfo {
  videoStream: VideoStream | null;
  audioStreams: AudioStream[];
  subtitleStreams: SubtitleStream[];
  fileStream: FileInfo | null;
  qualities: Quality[];
  cloudStorageInfo: CloudStorageInfo | null;
  directLinkQualities: DirectLinkQuality[];
  directLinkAudioStreams: AudioStream[];
  headers: JsonObject | null;
  raw: JsonObject;
}

export interface PlayConfig {
  guid: string | null;
  skipOpening: number | null;
  skipEnding: number | null;
  raw: JsonObject;
}

export interface ItemDetail {
  guid: string;
  title: string;
  tvTitle: string;
  parentTitle: string;
  type: string;
  poster: string | null;
  backdrops: string | null;
  overview: string | null;
  voteAverage: string;
  releaseDate: string | null;
  isFavorite: number;
  isWatched: number;
  seasonNumber: number;
  episodeNumber: number;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  duration: number;
  canPlay: number;
  playError: string;
  parentGuid: string;
  ancestorName: string;
  ancestorCategory: string | null;
  raw: JsonObject;
}

export function itemDetail(json: JsonObject): ItemDetail {
  return {
    guid: asString(json.guid),
    title: asString(json.title),
    tvTitle: asString(json.tv_title),
    parentTitle: asString(json.parent_title),
    type: asString(json.type),
    poster: asNullableString(json.posters) ?? asNullableString(json.poster),
    backdrops: asNullableString(json.backdrops),
    overview: asNullableString(json.overview),
    voteAverage: asString(json.vote_average),
    releaseDate: asNullableString(json.release_date),
    isFavorite: asInt(json.is_favorite),
    isWatched: asInt(json.is_watched),
    seasonNumber: asInt(json.season_number),
    episodeNumber: asInt(json.episode_number),
    numberOfSeasons: asInt(json.number_of_seasons),
    numberOfEpisodes: asInt(json.number_of_episodes),
    duration: asInt(json.duration),
    canPlay: asInt(json.can_play),
    playError: asString(json.play_error),
    parentGuid: asString(json.parent_guid),
    ancestorName: asString(json.ancestor_name),
    ancestorCategory: asNullableString(json.ancestor_category),
    raw: json,
  };
}

export interface PlayInfo {
  grandGuid: string;
  guid: string;
  parentGuid: string;
  playConfig: PlayConfig | null;
  ts: number;
  type: string;
  videoGuid: string;
  audioGuid: string;
  subtitleGuid: string;
  mediaGuid: string;
  item: ItemDetail | null;
  directLinkAudioIndex: number;
  raw: JsonObject;
}

export function streamList(json: JsonObject): StreamList {
  return {
    files: asObjectList(json.files).map(fileInfo),
    videoStreams: asObjectList(json.video_streams).map(videoStream),
    audioStreams: asObjectList(json.audio_streams).map(audioStream),
    subtitleStreams: asObjectList(json.subtitle_streams).map(subtitleStream),
    raw: json,
  };
}

export function streamInfo(json: JsonObject): StreamInfo {
  const cloud = asObject(json.cloud_storage_info);
  return {
    videoStream: asObject(json.video_stream) ? videoStream(asObject(json.video_stream)!) : null,
    audioStreams: asObjectList(json.audio_streams).map(audioStream),
    subtitleStreams: asObjectList(json.subtitle_streams).map(subtitleStream),
    fileStream: asObject(json.file_stream) ? fileInfo(asObject(json.file_stream)!) : null,
    qualities: asObjectList(json.qualities).map((quality) => ({
      bitrate: asInt(quality.bitrate),
      resolution: asString(quality.resolution),
      progressive: asBool(quality.progressive),
      isM3u8: asBool(quality.is_m3u8),
      raw: quality,
    })),
    cloudStorageInfo: cloud
      ? {
          cloudStorageType:
            cloud.cloud_storage_type === null || cloud.cloud_storage_type === undefined
              ? null
              : asInt(cloud.cloud_storage_type),
          cloudNickName: asNullableString(cloud.cloud_nick_name),
          valid: typeof cloud.valid === 'boolean' ? cloud.valid : null,
          disabled: typeof cloud.disabled === 'boolean' ? cloud.disabled : null,
          isVip: typeof cloud.is_vip === 'boolean' ? cloud.is_vip : null,
          raw: cloud,
        }
      : null,
    directLinkQualities: asObjectList(json.direct_link_qualities).map((quality) => ({
      bitrate: asInt(quality.bitrate),
      resolution: asString(quality.resolution),
      progressive: asBool(quality.progressive),
      url: asString(quality.url),
      isM3u8: asBool(quality.is_m3u8),
      expiredAt: asInt(quality.expiredAt),
      raw: quality,
    })),
    directLinkAudioStreams: asObjectList(json.direct_link_audio_streams).map(audioStream),
    headers: asObject(json.header),
    raw: json,
  };
}

export function playInfo(json: JsonObject): PlayInfo {
  const rawConfig = asObject(json.play_config);
  const rawItem = asObject(json.item);
  return {
    grandGuid: asString(json.grand_guid),
    guid: asString(json.guid),
    parentGuid: asString(json.parent_guid),
    playConfig: rawConfig
      ? {
          guid: asNullableString(rawConfig.guid),
          skipOpening:
            rawConfig.skip_opening === null || rawConfig.skip_opening === undefined
              ? null
              : asInt(rawConfig.skip_opening),
          skipEnding:
            rawConfig.skip_ending === null || rawConfig.skip_ending === undefined
              ? null
              : asInt(rawConfig.skip_ending),
          raw: rawConfig,
        }
      : null,
    ts: asInt(json.ts),
    type: asString(json.type),
    videoGuid: asString(json.video_guid),
    audioGuid: asString(json.audio_guid),
    subtitleGuid: asString(json.subtitle_guid),
    mediaGuid: asString(json.media_guid),
    item: rawItem ? itemDetail(rawItem) : null,
    directLinkAudioIndex: asInt(json.direct_link_audio_index),
    raw: json,
  };
}

export interface PlayVideoResponse {
  playLink: string;
  raw: JsonObject;
}

export function playVideoResponse(json: JsonObject): PlayVideoResponse {
  return { playLink: asString(json.play_link), raw: json };
}

export interface StreamRequest {
  mediaGuid: string;
  ip?: string;
  level?: number;
  header?: JsonObject;
}

export interface PlayPlayRequest {
  mediaGuid: string;
  videoGuid: string;
  videoEncoder: string;
  resolution: string;
  bitrate: number;
  audioGuid: string;
  startTimestamp?: number;
  audioEncoder?: string;
  subtitleGuid?: string;
  channels?: number;
  forcedSdr?: number;
}

export function playPlayRequestJson(request: PlayPlayRequest): JsonObject {
  return {
    media_guid: request.mediaGuid,
    video_guid: request.videoGuid,
    video_encoder: request.videoEncoder,
    resolution: request.resolution,
    bitrate: request.bitrate,
    startTimestamp: request.startTimestamp ?? 0,
    audio_encoder: request.audioEncoder ?? 'aac',
    audio_guid: request.audioGuid,
    subtitle_guid: request.subtitleGuid ?? '',
    channels: request.channels ?? 2,
    forced_sdr: request.forcedSdr ?? 0,
  };
}

export interface PlayRecordRequest {
  itemGuid: string;
  mediaGuid: string;
  videoGuid: string;
  audioGuid: string;
  subtitleGuid?: string;
  resolution?: string;
  bitrate?: number;
  ts?: number;
  duration?: number;
  playLink?: string;
  instanceId: string;
  directLinkAudioIndex?: number;
  lan?: string;
  instanceName?: string;
}

export function playRecordRequestJson(request: PlayRecordRequest): JsonObject {
  return {
    item_guid: request.itemGuid,
    media_guid: request.mediaGuid,
    video_guid: request.videoGuid,
    audio_guid: request.audioGuid,
    ...(request.subtitleGuid ? { subtitle_guid: request.subtitleGuid } : {}),
    resolution: request.resolution ?? '',
    bitrate: request.bitrate ?? 0,
    ts: request.ts ?? 0,
    duration: request.duration ?? 0,
    ...(request.playLink ? { play_link: request.playLink } : {}),
    instance_id: request.instanceId,
    direct_link_audio_index: request.directLinkAudioIndex ?? 0,
    lan: request.lan ?? '',
    instance_name: request.instanceName ?? '',
  };
}

export interface Danmaku {
  text: string;
  time: number;
  color: string;
  border: boolean;
  mode: number;
}

export interface DanmakuQuery {
  doubanId: string;
  episodeNumber: number;
  episodeTitle: string;
  title: string;
  seasonNumber: number;
  season: boolean;
  guid: string;
  parentGuid: string;
}

export function danmakuQueryParams(query: DanmakuQuery): Record<string, string> {
  return {
    douban_id: query.doubanId,
    episode_number: String(query.episodeNumber),
    episode_title: query.episodeTitle,
    title: query.title,
    season_number: String(query.seasonNumber),
    season: String(query.season),
    guid: query.guid,
    parent_guid: query.parentGuid,
  };
}
