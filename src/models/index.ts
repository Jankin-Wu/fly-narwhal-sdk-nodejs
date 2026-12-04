/** Typed models for the FlyNarwhal `/api/**` surface. */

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
