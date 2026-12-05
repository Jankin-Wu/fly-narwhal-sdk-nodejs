import { ServerEndpoints } from '../endpoints';
import type { AnalysisWatcherSource } from '../analysis-watcher';
import {
  AnalyzeRequest,
  AnalysisStatus,
  CronPreview,
  EpisodeSegments,
  GpuDecodeConfig,
  GpuDecodeConfigRequest,
  HardwareAccelerationInfo,
  SmartSkipConfig,
  ThumbnailCronPreviewRequest,
  ThumbnailGenerateRequest,
  ThumbnailScanConfig,
  ThumbnailScanConfigRequest,
  ThumbnailScanFailure,
  ThumbnailStatus,
  UpdateSeasonStatusRequest,
  analysisStatus,
  analyzeRequestJson,
  asObject,
  asObjectList,
  cronPreview,
  episodeSegments,
  gpuDecodeConfig,
  gpuDecodeConfigRequestJson,
  hardwareAccelerationInfo,
  smartSkipConfig,
  thumbnailCronPreviewRequestJson,
  thumbnailGenerateRequestJson,
  thumbnailScanConfig,
  thumbnailScanConfigRequestJson,
  thumbnailScanFailure,
  thumbnailStatus,
} from '../models';
import type { Transport } from '../transport';

export class AnalysisApi implements AnalysisWatcherSource {
  constructor(private readonly transport: Transport) {}

  async analyze(request: AnalyzeRequest): Promise<string> {
    const data = await this.transport.post(
      ServerEndpoints.analyze,
      analyzeRequestJson(request),
    );
    return data === null || data === undefined ? '' : String(data);
  }

  async updateSeasonStatus(request: UpdateSeasonStatusRequest): Promise<void> {
    await this.transport.post(ServerEndpoints.seasonStatus, {
      season_guids: request.seasonGuids,
      status: request.status,
    });
  }

  async status(options: { type?: string; guid: string }): Promise<AnalysisStatus> {
    const data = await this.transport.get(ServerEndpoints.analysisStatus, {
      type: options.type ?? 'SEASON',
      guid: options.guid,
    });
    return analysisStatus(data);
  }

  async segments(episodeGuid: string): Promise<EpisodeSegments> {
    const data = await this.transport.get(ServerEndpoints.segments, {
      episodeGuid,
    });
    return episodeSegments(asObject(data) ?? {});
  }

  async getSmartSkipConfig(userGuid?: string): Promise<SmartSkipConfig> {
    const data = await this.transport.get(ServerEndpoints.smartSkipConfig, {
      ...(userGuid ? { user_guid: userGuid } : {}),
    });
    return smartSkipConfig(asObject(data) ?? {});
  }

  async saveSmartSkipConfig(options: {
    userGuid: string;
    config: SmartSkipConfig;
  }): Promise<void> {
    const { raw, ...config } = options.config;
    void raw;
    await this.transport.post(ServerEndpoints.smartSkipConfig, {
      user_guid: options.userGuid,
      config,
    });
  }

  async hardwareAcceleration(): Promise<HardwareAccelerationInfo> {
    const data = await this.transport.get(ServerEndpoints.hardwareAcceleration);
    return hardwareAccelerationInfo(asObject(data) ?? {});
  }

  /**
   * Server-wide GPU decode setting (server >= 2.1.0). It governs every server
   * ffmpeg use: analysis scans and thumbnail generation.
   */
  async getGpuDecodeConfig(): Promise<GpuDecodeConfig> {
    const data = await this.transport.get(ServerEndpoints.gpuDecodeConfig);
    return gpuDecodeConfig(asObject(data) ?? {});
  }

  /** Saves the server-wide GPU decode setting and returns the stored config. */
  async saveGpuDecodeConfig(
    request: GpuDecodeConfigRequest,
  ): Promise<GpuDecodeConfig> {
    const data = await this.transport.post(
      ServerEndpoints.gpuDecodeConfig,
      gpuDecodeConfigRequestJson(request),
    );
    return gpuDecodeConfig(asObject(data) ?? {});
  }

  async generateThumbnails(request: ThumbnailGenerateRequest): Promise<ThumbnailStatus> {
    const data = await this.transport.post(
      ServerEndpoints.thumbnailsGenerate,
      thumbnailGenerateRequestJson(request),
    );
    return thumbnailStatus(asObject(data) ?? {});
  }

  async thumbnailStatus(options: {
    guid: string;
    filePath?: string;
  }): Promise<ThumbnailStatus> {
    const data = await this.transport.get(ServerEndpoints.thumbnailsStatus, {
      guid: options.guid,
      ...(options.filePath ? { file_path: options.filePath } : {}),
    });
    return thumbnailStatus(asObject(data) ?? {});
  }

  async thumbnailSprite(options: {
    guid: string;
    index: number;
    generation: number;
  }): Promise<Buffer> {
    return this.transport.requestBytes(ServerEndpoints.thumbnailsSprite, {
      query: {
        guid: options.guid,
        index: options.index,
        generation: options.generation,
      },
    });
  }

  async getThumbnailScanConfig(): Promise<ThumbnailScanConfig> {
    const data = await this.transport.get(ServerEndpoints.thumbnailScanConfig);
    return thumbnailScanConfig(asObject(data) ?? {});
  }

  async saveThumbnailScanConfig(
    request: ThumbnailScanConfigRequest,
  ): Promise<ThumbnailScanConfig> {
    const data = await this.transport.post(
      ServerEndpoints.thumbnailScanConfig,
      thumbnailScanConfigRequestJson(request),
    );
    return thumbnailScanConfig(asObject(data) ?? {});
  }

  async triggerThumbnailScan(options: { dirs?: string[] } = {}): Promise<ThumbnailScanConfig> {
    const data = await this.transport.post(
      ServerEndpoints.thumbnailScanTrigger,
      options.dirs === undefined ? undefined : { dirs: options.dirs },
    );
    return thumbnailScanConfig(asObject(data) ?? {});
  }

  async thumbnailScanRun(id: number): Promise<ThumbnailScanConfig> {
    const data = await this.transport.get(ServerEndpoints.thumbnailScanRun(id));
    return thumbnailScanConfig(asObject(data) ?? {});
  }

  async thumbnailScanRunFailures(id: number): Promise<ThumbnailScanFailure[]> {
    const data = await this.transport.get(
      ServerEndpoints.thumbnailScanRunFailures(id),
    );
    return asObjectList(data).map(thumbnailScanFailure);
  }

  async previewThumbnailCron(
    request: ThumbnailCronPreviewRequest,
  ): Promise<CronPreview> {
    const data = await this.transport.post(
      ServerEndpoints.thumbnailScanCronPreview,
      thumbnailCronPreviewRequestJson(request),
    );
    return cronPreview(asObject(data) ?? {});
  }
}
