# @flynarwhal/sdk

飞鲸影视（FlyNarwhal / trim.media）服务端 SDK，Node.js / TypeScript 版本。

仓库地址：<https://github.com/Jankin-Wu/fly-narwhal-sdk-nodejs>。仓库根目录就是包根目录，
可以直接作为 git 依赖引用。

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
  baseUrl: 'https://nas.local:5666', // 媒体 API 地址，运行时提供
  authCode: 'FNK2_...',              // 授权码，运行时提供
});

console.log(await client.server.getVersion());
client.close();
```

`/api/**` 与媒体 API 不在同一 origin 时，再传 `serverBaseUrl`：

```js
const client = await FlyNarwhalClient.create({
  baseUrl: 'https://nas.local:5666',
  serverBaseUrl: 'https://nas.local:5367',
  authCode: process.env.FLY_AUTH_CODE,
});
```

## 主要 API

```js
// 服务端
await client.server.getVersion();
await client.server.activate({ instanceLabel: 'my-app' });
await client.server.me();

// 媒体库
await client.media.login({ username: 'user', password: 'secret' });
await client.media.userInfo();
const libraries = await client.media.mediaDbList();
const items = await client.media.itemList({
  ancestorGuid: libraries[0].guid,
  pageSize: 20,
});
const playInfo = await client.media.playInfo({
  itemGuid: items.list[0].guid,
  mediaGuid: libraries[0].guid,
});
const streams = await client.media.streamList(items.list[0].guid);
const link = await client.media.playVideo({
  mediaGuid: streams.videoStreams[0].mediaGuid,
  videoGuid: streams.videoStreams[0].guid,
  videoEncoder: 'h264',
  resolution: streams.videoStreams[0].resolutionType,
  bitrate: streams.videoStreams[0].bps,
  audioGuid: streams.audioStreams[0].guid,
});
```

未包装的接口可以用通用请求，会自动带上认证与响应处理：

```js
const data = await client.media.request('/v/api/v1/media/db/list', {
  method: 'POST',
  body: { req: 'mediadb.list' },
});
const bytes = await client.media.requestBytes('/v/api/v1/sys/img', {
  url: '...',
});
```

## Demo

```bash
./example/run.sh version --base-url https://nas:5666 --auth-code FNK2_...
./example/run.sh dev version --base-url https://nas:5666 --auth-code FNK2_...
./example/run.sh release arm64 libraries --base-url https://nas:5666 --auth-code FNK2_...
```

可用命令：`version`、`activate`、`me`、`login`、`userinfo`、`libraries`、`items`、
`search`、`play-info`、`segments`、`request`。不带参数运行可查看帮助。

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

AGPL-3.0
