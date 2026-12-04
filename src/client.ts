import { AnalysisApi } from './apis/analysis-api';
import { DanmuApi } from './apis/danmu-api';
import { MediaApi } from './apis/media-api';
import { ServerApi } from './apis/server-api';
import { parseFnk2, type Fnk2Code } from './client-code';
import { resolveConfig, type ResolvedSdkConfig, type SdkConfig, type SdkMode } from './config';
import { generateInstanceId, resolveHostEnvironment } from './instance-id';
import { Transport } from './transport';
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
  readonly media: MediaApi;
  readonly analysis: AnalysisApi;
  readonly danmu: DanmuApi;

  private readonly transport: Transport;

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
    this.media = new MediaApi(this.transport);
    this.analysis = new AnalysisApi(this.transport);
    this.danmu = new DanmuApi(this.transport);
  }

  get token(): string {
    return this.transport.token;
  }

  set token(value: string) {
    this.transport.token = value;
  }

  get cookie(): string {
    return this.transport.cookie;
  }

  set cookie(value: string) {
    this.transport.cookie = value;
  }

  /** Present for parity with the Dart SDK; fetch keeps no client handle. */
  close(): void {}

  static async create(config: SdkConfig): Promise<FlyNarwhalClient> {
    const resolved = resolveConfig(config);
    const code: Fnk2Code | null = parseFnk2(resolved.authCode);
    const instanceId =
      resolved.instanceId && resolved.instanceId.trim().length > 0
        ? resolved.instanceId.trim()
        : generateInstanceId(resolveHostEnvironment());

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
      token: resolved.token,
      cookie: resolved.cookie,
    });
    return new FlyNarwhalClient({
      config: resolved,
      mode: resolved.mode,
      instanceId,
      transport,
    });
  }
}
