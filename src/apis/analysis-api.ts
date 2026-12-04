import { ServerEndpoints } from '../endpoints';
import {
  AnalyzeRequest,
  AnalysisStatus,
  EpisodeSegments,
  HardwareAccelerationInfo,
  SmartSkipConfig,
  UpdateSeasonStatusRequest,
  analysisStatus,
  analyzeRequestJson,
  asObject,
  episodeSegments,
  hardwareAccelerationInfo,
  smartSkipConfig,
} from '../models';
import type { Transport } from '../transport';

export class AnalysisApi {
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
}
