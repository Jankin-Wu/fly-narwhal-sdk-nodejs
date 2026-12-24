import { AnalysisApi } from './apis/analysis-api';
import { DanmuApi } from './apis/danmu-api';
import { ServerApi } from './apis/server-api';
import { parseFnk2, type Fnk2Code } from './client-code';
import { resolveConfig, type ResolvedSdkConfig, type SdkConfig, type SdkMode } from './config';
import {
  generateInstanceId,
  resolveHostProjectName,
  resolveInstanceIdEnvironment,
} from './instance-id';
import { Transport } from './transport';
import { ThumbnailPreviewService } from './thumbnail-preview';
import { loadWhiteboxSigner, type WhiteboxSigner } from './whitebox';

/**
 * Entry point for the FlyNarwhal SDK.
 *
 * `create` resolves the white-box library before the first request. The
 * default build mode is release; use `--mode dev` at build time (or pass
 * `mode: 'dev'`) to skip the white-box requirement.
 */
export class FlyNarwhalClient {
  readonly config: ResolvedSdkConfig;
  readonly mode: SdkMode;
  readonly instanceId: string;
  readonly server: ServerApi;
  readonly analysis: AnalysisApi;
  readonly danmu: DanmuApi;

  private readonly transport: Transport;
  private thumbnailPreviewService?: ThumbnailPreviewService;

  private constructor(options: {
    config: ResolvedSdkConfig;
    mode: SdkMode;
    instanceId: string;
    transport: Transport;
  }) {
    this.config = options.config;
    this.mode = options.mode;
    this.instanceId = options.instanceId;
    this.transport = options.transport;
    this.server = new ServerApi(this.transport);
    this.analysis = new AnalysisApi(this.transport);
    this.danmu = new DanmuApi(this.transport);
  }

  /** Ready-to-use timestamp thumbnails. Created on first access. */
  get thumbnailPreview(): ThumbnailPreviewService {
    this.thumbnailPreviewService ??= new ThumbnailPreviewService(this.analysis);
    return this.thumbnailPreviewService;
  }

  /** Present for parity with the Dart SDK; fetch keeps no client handle. */
  close(): void {
    this.thumbnailPreviewService?.dispose();
    this.thumbnailPreviewService = undefined;
  }

  static async create(config: SdkConfig): Promise<FlyNarwhalClient> {
    const resolved = resolveConfig(config);
    const code: Fnk2Code | null = parseFnk2(resolved.authCode);
    let instanceId: string;
    if (resolved.instanceId && resolved.instanceId.trim().length > 0) {
      instanceId = resolved.instanceId.trim();
    } else {
      const environment = resolveInstanceIdEnvironment();
      instanceId = generateInstanceId({
        deviceSegment: environment.deviceSegment,
        platformSegment: environment.platformSegment,
        machineSegment: environment.machineSegment,
        client: resolved.instanceIdClient?.trim() || resolveHostProjectName(),
      });
    }

    let signer: WhiteboxSigner | null = resolved.whiteboxSigner ?? null;
    if (!signer && resolved.mode === 'release') {
      signer = loadWhiteboxSigner({
        mode: resolved.mode,
        path: resolved.whiteboxPath,
      });
    }

    const transport = new Transport({
      config: resolved,
      mode: resolved.mode,
      instanceId,
      code,
      signer,
    });
    return new FlyNarwhalClient({
      config: resolved,
      mode: resolved.mode,
      instanceId,
      transport,
    });
  }
}
