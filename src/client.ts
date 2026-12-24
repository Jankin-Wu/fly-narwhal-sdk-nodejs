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
import { loadWhiteboxSignerAsync } from './whitebox';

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
  private readonly closeSigner?: () => void;

  private constructor(options: {
    config: ResolvedSdkConfig;
    mode: SdkMode;
    instanceId: string;
    transport: Transport;
    closeSigner?: () => void;
  }) {
    this.config = options.config;
    this.mode = options.mode;
    this.instanceId = options.instanceId;
    this.transport = options.transport;
    this.server = new ServerApi(this.transport);
    this.analysis = new AnalysisApi(this.transport);
    this.danmu = new DanmuApi(this.transport);
    this.closeSigner = options.closeSigner;
  }

  /** Ready-to-use timestamp thumbnails. Created on first access. */
  get thumbnailPreview(): ThumbnailPreviewService {
    this.thumbnailPreviewService ??= new ThumbnailPreviewService(this.analysis);
    return this.thumbnailPreviewService;
  }

  /** Releases client-owned resources and rejects pending white-box signatures. */
  close(): void {
    this.thumbnailPreviewService?.dispose();
    this.thumbnailPreviewService = undefined;
    this.closeSigner?.();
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

    const ownedSigner = !resolved.whiteboxSigner && resolved.mode === 'release'
      ? await loadWhiteboxSignerAsync({ mode: resolved.mode, path: resolved.whiteboxPath })
      : null;
    const signer = resolved.whiteboxSigner ?? ownedSigner;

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
      closeSigner: ownedSigner && 'close' in ownedSigner ? () => ownedSigner.close() : undefined,
    });
  }
}
