# @flynarwhal/sdk

飞鲸影视（FlyNarwhal）服务端 SDK，Node.js / TypeScript 版本。

仓库地址：<https://github.com/Jankin-Wu/fly-narwhal-sdk-nodejs>。仓库根目录就是包根目录，
可以直接作为 git 依赖引用。

本 SDK 只调用**用户自己的飞鲸影视服务端**的 `/api/**` 接口，不包含飞牛影视（fnOS）
媒体接口，也不包含其 Authx / Signx 签名。所有请求使用 FNK2 授权码 + Fnauth 签名，
release 模式额外携带由白盒程序生成的 Fnwb 构建证明。

- 默认 **release** 编译；dev 必须显式指定。
- release 需要白盒程序，仓库已内置 macOS / Windows / Linux × arm64 / x64 六个架构，
  构建时自动选用当前平台对应的那一个，无需额外下载。
- dev 不加载白盒程序，其余行为与 release 相同。

要求 Node.js 18 及以上。

## 引用

### 作为 git 依赖（推荐）

在消费方 `package.json` 中：

```json
{
  "dependencies": {
    "@flynarwhal/sdk": "git+https://github.com/Jankin-Wu/fly-narwhal-sdk-nodejs.git"
  }
}
```

```bash
npm install
```

npm 在安装 git 依赖时会自动执行 `prepare`，默认按 release 构建，产物在 `dist/`。
如需使用 dev 模式：

```bash
FLY_SDK_MODE=dev npm install
```

建议用 tag 或 commit 固定版本：

```json
"@flynarwhal/sdk": "git+https://github.com/Jankin-Wu/fly-narwhal-sdk-nodejs.git#<tag-or-commit>"
```

### 使用本地检出

```bash
git clone https://github.com/Jankin-Wu/fly-narwhal-sdk-nodejs.git
cd fly-narwhal-sdk-nodejs
npm install
npm run build:release   # 默认 release；dev 用 npm run build:dev
```

消费方 `package.json`：

```json
{
  "dependencies": {
    "@flynarwhal/sdk": "file:../fly-narwhal-sdk-nodejs"
  }
}
```

## 编译模式

| 命令 | 模式 | 说明 |
|---|---|---|
| `npm run build` / `npm run build:release` | release | 默认，使用当前平台的白盒程序 |
| `npm run build:dev` | dev | 不使用白盒程序 |

也可以直接调用：

```bash
node scripts/prepare-native.mjs            # release
node scripts/prepare-native.mjs --mode dev # dev
```

release 构建会从仓库内的 `whitebox/` 选取与当前平台匹配的库并复制到 `native/`；
模式与目标平台会记录在构建产物中。白盒程序缺失时 release 构建直接失败，不会静默降级。

## 架构选择

默认跟随构建环境：

```
macOS → darwin   Windows → windows   Linux → linux
arm64/aarch64 → arm64   x64/amd64 → x64
```

交叉指定（例如为另一台机器准备产物）时使用 `--arch` / `--os`：

```bash
npm run build:release -- --arch x64
npm run build:release -- --os linux --arch arm64
```

等价的环境变量：`FLY_SDK_WB_ARCH`、`FLY_SDK_WB_OS`。

## 初始化

```js
// CommonJS
const { FlyNarwhalClient } = require('@flynarwhal/sdk');

// ESM / TypeScript
// import { FlyNarwhalClient } from '@flynarwhal/sdk';

const client = await FlyNarwhalClient.create({
  serverBaseUrl: 'https://nas.local:5365', // 飞鲸服务端地址，运行时提供
  authCode: 'FNK2_...',                    // 授权码，运行时提供
});

console.log(await client.server.getVersion());
client.close();
```

`serverBaseUrl` 指向飞鲸影视服务端本身（不是 NAS 的飞牛影视媒体端口）。

### 实例 ID

未传 `instanceId` 时，SDK 按与桌面客户端相同的规则生成实例 ID：

| 平台 | 形状 | 示例 |
|---|---|---|
| macOS | `<机型>-<芯片>-<client>-<6hex>` | `mac-m4pro-myapp-c5e52e` |
| Windows | `windows-<设备名>-<client>-<6hex>` | `windows-va6j500-myapp-1a2b3c` |
| Linux | `<发行版>[-<machine-id 前 8 位>]-<client>-<6hex>` | `ubuntu-a1b2c3d4-myapp-3f9a2b` |

第三段是应用名称，桌面客户端固定为 `fn`。`instanceIdClient` 未设置或为空白时，
SDK 从当前目录向上查找最近的 `package.json.name` 作为宿主项目名；也可以显式覆盖：

```js
const client = await FlyNarwhalClient.create({
  serverBaseUrl: 'https://nas.local:5365',
  authCode: 'FNK2_...',
  instanceIdClient: 'myapp',
});
```

需要完全自定义时可直接传 `instanceId`，此时不再生成。

## 主要 API

```js
// 服务端
await client.server.getVersion();
await client.server.activate({ instanceLabel: 'my-app' });
await client.server.me();

// 智能分析
await client.analysis.status({ type: 'SEASON', guid: seasonGuid });
await client.analysis.segments(episodeGuid);
await client.analysis.hardwareAcceleration();
await client.analysis.getGpuDecodeConfig();
await client.analysis.saveGpuDecodeConfig({
  hwAccel: 'gpu0',
  hwAccelEnabled: true,
  hwAccelCpuFallback: true,
});
await client.analysis.getSmartSkipConfig(userGuid);
await client.analysis.saveSmartSkipConfig({ userGuid, config });

// 缩略图精截图
await client.analysis.generateThumbnails({
  guid: itemGuid,
  filePath: mediaPath,
});
const status = await client.analysis.thumbnailStatus({
  guid: itemGuid,
  filePath: mediaPath,
});
const jpeg = await client.analysis.thumbnailSprite({
  guid: itemGuid,
  index: 0,
  generation: status.generation,
});

// 缩略图定时扫描
const scan = await client.analysis.getThumbnailScanConfig();
const preview = await client.analysis.previewThumbnailCron({
  cron: '0 0 3 * * ?',
  count: 5,
});
await client.analysis.saveThumbnailScanConfig({
  enabled: true,
  cron: '0 0 3 * * ?',
  dirs: ['/vol1/media'],
});
const running = await client.analysis.triggerThumbnailScan();
const run = await client.analysis.thumbnailScanRun(running.lastRunId);
const failures = await client.analysis.thumbnailScanRunFailures(
  running.lastRunId,
);

// 弹幕（SSE）
const danmaku = await client.danmu.getDanmaku(query);

// 弹幕源配置
const source = await client.danmu.getSourceConfig();
await client.danmu.saveDandanRelay(source.dandan);
await client.danmu.saveFallbackServer({
  id: null,
  name: 'backup',
  url: 'https://danmu.example',
  enabled: true,
});
await client.danmu.deleteFallbackServer(serverId);
await client.danmu.saveDandanAccount(source.dandanAccount);
await client.danmu.setDandanPreferred({ officialPreferred: true });
const probe = await client.danmu.testDandanAccount(source.dandanAccount);
```

## 错误分类

`classifyFlyNarwhalError` 把异常映射为稳定的类别，不包含任何本地化文案：

```js
import { classifyFlyNarwhalError } from '@flynarwhal/sdk';

const info = classifyFlyNarwhalError(error, {
  unsupportedPaths: ['/api/analysis/thumbnails/scan/config'],
});
switch (info.kind) {
  case 'network':
    // 可直接重试
    break;
  case 'clientVersion':
    // 提示升级；info.message 是服务端原文
    break;
  case 'unsupportedFeature':
    // 旧服务端没有这个功能，降级隐藏入口
    break;
}
if (info.retryable) {
  // network / 5xx
}
```

`kind` 取值为 `config`、`network`、`authCode`、`clientVersion`、`buildProof`、`legacyAuthDisabled`、`unsupportedFeature`、`http`、`business`、`unknown`。网络错误与 5xx 的 `retryable` 为 true，其余为 false。`unsupportedPaths` 只有在 404 且路径精确匹配时才判为 `unsupportedFeature`。

## 弹幕选集与归一化

`/api/danmu/get` 可能按集号、`default` 或旧版 `0`/`1` 返回。`selectDanmaku` 按播放器的规则选出当前集并做过滤排序：

```js
import { selectDanmaku } from '@flynarwhal/sdk';

const payload = await client.danmu.getDanmaku(query);
const selection = selectDanmaku(payload, {
  episodeNumber,                    // 电影传 0
  allowLegacyKeyFallback: true,     // 兼容 2.0.0 之前的服务端
});
// selection.key / selection.usedLegacyFallback
// selection.items 已过滤空文本、非法时间并稳定排序
```

非零集号只接受该数字 key，找不到就返回空，不会回退到别的集。整部作品优先 `default`；仅在 `allowLegacyKeyFallback` 为 true 时才回退 `0`/`1` 或单条目 key。

## 分析任务监听

`AnalysisWatcher` 负责轮询状态、处理终止态，并在剧集完成时自动取分段：

```js
import { AnalysisWatcher } from '@flynarwhal/sdk';

const watcher = new AnalysisWatcher(client.analysis);

const snapshot = await watcher.waitForCompletion({
  type: 'episode',
  guid: episodeGuid,
  pollIntervalMs: 10_000,
  startupGracePolls: 6,
});
if (snapshot.error) {
  // FAILED 或不可重试错误
}
const segments = snapshot.segments;

// 或逐次消费轮询结果，AbortSignal 可立即停止
const controller = new AbortController();
for await (const update of watcher.watch({
  type: 'season',
  guid: seasonGuid,
  signal: controller.signal,
})) {
  if (update.isTerminal) break;
}

// 提交前探测服务端最低客户端版本
const gate = await watcher.checkClientVersion();
if (!gate.ok) {
  // gate.message 是服务端原文
}
```

默认每 10 秒轮询；`loadSegmentsOnSuccess` 默认为 true，但只有 `type: 'episode'` 会请求 `/api/analysis/segments`，季状态没有单集 guid。网络错误和请求超时会自动重试，其他错误以终止快照返回。触发 `AbortSignal` 后会停止后续轮询。`startupGracePolls` 用于提交后服务端尚未进入运行态的宽限轮询。

## 缩略图预览

`client.thumbnailPreview` 内置生成触发、轮询、时间戳定位、sprite 拉取与裁剪、磁盘和内存缓存，调用方只需给出 media guid、文件路径和时间戳：

```js
const png = await client.thumbnailPreview.getThumbnail({
  guid: itemGuid,
  filePath: mediaPath,
  timestampMs: 65 * 1000,
});
if (png) {
  // 该时间点的 PNG Buffer。
}
```

取不到时返回 `null`，不会抛出异常；传 `throwOnUnavailable: true` 可改为抛 `ThumbnailPreviewUnavailableError`。

```js
await client.thumbnailPreview.prefetch({ guid, filePath, timestampMs });
client.thumbnailPreview.invalidate({ guid });
await client.thumbnailPreview.clearCache({ guid });
```

默认轮询 1 秒、最长等待 60 秒、磁盘缓存上限 500MB、内存保留 4 张解码后的 sheet。需要调整时可直接构造
`new ThumbnailPreviewService(client.analysis, { cacheDir, pollIntervalMs, ... })`。

未包装的 `/api/**` 接口可以用通用请求，会自动带上 Fnauth / Fnwb 签名与响应解密：

```js
const data = await client.server.request('/api/client/me');

const sprite = await client.server.requestBytes(
  '/api/analysis/thumbnails/sprite',
  { guid: '...', index: 0, generation: 1 },
);
```

## cron 表达式校验

缩略图定时任务的 cron 表达式可在本地校验，无需请求服务端。规则为 Quartz 方言：6 个字段（秒 分 时 日 月 周）或 7 个字段（末尾加年），日与周必须恰好一个写 `?`。

```js
import {
  CronExpression,
  CronFormatError,
  checkCronExpression,
} from '@flynarwhal/sdk';

// 只判断合法性
if (CronExpression.isValid('0 0 3 * * ?')) {
  // ...
}

// 拿到解析结果与错误原因（不抛异常）
const result = checkCronExpression('0 0/30 * * * ?');
console.log(result.valid);       // true
console.log(result.description); // 每 30 分钟（常见形状有中文摘要，否则为 null）

// 需要异常时
try {
  CronExpression.parse('0 61 * * * ?');
} catch (error) {
  if (error instanceof CronFormatError) {
    console.log(error.message); // invalid minute field "61"
  }
}
```

校验只判断表达式是否合法；需要「接下来几次执行时间」时调用 `client.analysis.previewThumbnailCron(...)` 由服务端计算。

## Demo

```bash
./example/run.sh version --server-base-url https://nas:5365 --auth-code FNK2_...
./example/run.sh dev version ...
./example/run.sh release arm64 version ...
```

可用命令：`version`、`activate`、`me`、`status`、`segments`、`hardware`、`gpu-config`、
`gpu-save`、`thumbnail-generate`、`thumbnail-status`、`thumbnail-sprite`、`scan-config`、`scan-save`、
`scan-preview`、`scan-trigger`、`scan-run`、`scan-failures`、`danmu-config`、
`danmu-dandan-save`、`danmu-fallback-save`、`danmu-fallback-delete`、`danmu-account-save`、
`danmu-preferred`、`danmu-account-test`、`request`。
不带参数运行可查看帮助。

## 测试

```bash
npm install --ignore-scripts
npm test            # dev：构建并以 dev 模式跑单元测试
npm run test:release  # release：使用本机白盒程序跑同一套测试
```

## 凭据

授权码（FNK2）与服务地址由使用方在运行时提供，不应提交到仓库。`example/` 中的凭据
仅用于本地演示，未写入版本控制。

## License

MIT
