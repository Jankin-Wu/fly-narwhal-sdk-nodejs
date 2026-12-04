/**
 * Minimal Node.js demo for @flynarwhal/sdk.
 *
 *   ./example/run.sh version --server-base-url https://nas:5365 --auth-code FNK2_...
 */
import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';

import { FlyNarwhalClient } from '../src/index';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'server-base-url': { type: 'string' },
    'auth-code': { type: 'string' },
    'instance-id': { type: 'string' },
    'client-version': { type: 'string' },
    label: { type: 'string' },
    guid: { type: 'string' },
    type: { type: 'string' },
    episode: { type: 'string' },
    path: { type: 'string' },
    force: { type: 'string' },
    index: { type: 'string' },
    generation: { type: 'string' },
    out: { type: 'string' },
    cron: { type: 'string' },
    count: { type: 'string' },
    dirs: { type: 'string' },
    'run-id': { type: 'string' },
    url: { type: 'string' },
    enabled: { type: 'string' },
    priority: { type: 'string' },
    id: { type: 'string' },
    name: { type: 'string' },
    'app-id': { type: 'string' },
    'app-secret': { type: 'string' },
    'official-preferred': { type: 'string' },
    'download-url': { type: 'string' },
    hash: { type: 'string' },
    'proxy-url': { type: 'string' },
    method: { type: 'string' },
    query: { type: 'string' },
    body: { type: 'string' },
  },
});

const command = positionals[0] ?? 'help';

function print(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function parseJsonArgument(name: string): unknown {
  const raw = values[name as keyof typeof values] as string | undefined;
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`--${name} must be valid JSON: ${(error as Error).message}`);
  }
}

function optionalInt(name: string): number | undefined {
  const raw = values[name as keyof typeof values] as string | undefined;
  if (raw === undefined || raw === '') return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) throw new Error(`--${name} must be an integer`);
  return parsed;
}

function requiredInt(name: string): number {
  const value = optionalInt(name);
  if (value === undefined) throw new Error(`--${name} is required`);
  return value;
}

function parseBool(name: string, fallback: boolean): boolean {
  const raw = values[name as keyof typeof values] as string | undefined;
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`--${name} must be true or false`);
}

function parseDirs(): string[] | undefined {
  const raw = values.dirs;
  if (raw === undefined || raw === '') return undefined;
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
    throw new Error('--dirs must be a JSON array of strings');
  }
  return parsed as string[];
}

function help(): void {
  console.log(`FlyNarwhal SDK demo (build mode is chosen at build time; default release)

This SDK only calls the user's own FlyNarwhal server /api/** endpoints.

Usage: ./example/run.sh <command> [options]

Global options:
  --server-base-url <url>   FlyNarwhal server origin (env FLY_SERVER_BASE_URL)
  --auth-code <FNK2_...>    per-client code (env FLY_AUTH_CODE)
  --instance-id <id>        override the generated instance id (env FLY_INSTANCE_ID)
  --client-version <v>      sent as X-Client-Version

Commands:
  version                   GET /api/config/version
  activate [--label <s>]    POST /api/client/activate
  me                        GET /api/client/me
  status --guid <guid> [--type SEASON]
                            GET /api/analysis/status
  segments --episode <guid> GET /api/analysis/segments
  hardware                  GET /api/analysis/hardware-acceleration

Thumbnails:
  thumbnail-generate --guid <guid> --path <media path> [--force true]
  thumbnail-status --guid <guid> [--path <media path>]
  thumbnail-sprite --guid <guid> --index <n> --generation <n> [--out <file>]
  scan-config               GET /api/analysis/thumbnails/scan/config
  scan-save --cron <expr> --dirs '["/vol1/media"]' [--enabled true]
  scan-preview --cron <expr> [--count 8]
  scan-trigger [--dirs '["/vol1/media"]']
  scan-run --run-id <id>
  scan-failures --run-id <id>

Danmu source config:
  danmu-config
  danmu-dandan-save --url <url> [--enabled true] [--priority 0]
  danmu-fallback-save [--id <id>] [--name <name>] --url <url> [--enabled true]
  danmu-fallback-delete --id <id>
  danmu-account-save [--app-id <id>] [--app-secret <secret>]
                     [--enabled true] [--priority 0]
  danmu-preferred --official-preferred true
  danmu-account-test [--app-id <id>] [--app-secret <secret>]

Server update (SSE):
  update --download-url <url> [--hash <sha256>] [--proxy-url <url>]

Other:
  request --path <path> [--method GET] [--query <json>] [--body <json>]
`);
}

async function main(): Promise<void> {
  if (command === 'help' || command === '--help' || command === '-h') {
    help();
    return;
  }

  const serverBaseUrl =
    values['server-base-url'] ?? process.env.FLY_SERVER_BASE_URL;
  if (!serverBaseUrl) {
    throw new Error('missing --server-base-url (or FLY_SERVER_BASE_URL)');
  }

  const client = await FlyNarwhalClient.create({
    serverBaseUrl,
    authCode: values['auth-code'] ?? process.env.FLY_AUTH_CODE ?? '',
    instanceId: values['instance-id'] ?? process.env.FLY_INSTANCE_ID,
    clientVersion: values['client-version'],
  });

  console.log(`mode=${client.mode} instance=${client.instanceId}`);
  switch (command) {
    case 'version':
      print(await client.server.getVersion());
      break;
    case 'activate':
      print(await client.server.activate({ instanceLabel: values.label ?? 'node-demo' }));
      break;
    case 'me':
      print(await client.server.me());
      break;
    case 'status':
      if (!values.guid) throw new Error('status requires --guid');
      print(
        await client.analysis.status({
          type: values.type ?? 'SEASON',
          guid: values.guid,
        }),
      );
      break;
    case 'segments':
      if (!values.episode) throw new Error('segments requires --episode');
      print(await client.analysis.segments(values.episode));
      break;
    case 'hardware':
      print(await client.analysis.hardwareAcceleration());
      break;
    case 'thumbnail-generate':
      if (!values.guid) throw new Error('thumbnail-generate requires --guid');
      if (!values.path) throw new Error('thumbnail-generate requires --path');
      print(
        await client.analysis.generateThumbnails({
          guid: values.guid,
          filePath: values.path,
          force: parseBool('force', false),
        }),
      );
      break;
    case 'thumbnail-status': {
      if (!values.guid) throw new Error('thumbnail-status requires --guid');
      print(
        await client.analysis.thumbnailStatus({
          guid: values.guid,
          filePath: values.path,
        }),
      );
      break;
    }
    case 'thumbnail-sprite': {
      if (!values.guid) throw new Error('thumbnail-sprite requires --guid');
      const bytes = await client.analysis.thumbnailSprite({
        guid: values.guid,
        index: requiredInt('index'),
        generation: requiredInt('generation'),
      });
      if (values.out) {
        writeFileSync(values.out, bytes);
        print({ bytes: bytes.length, out: values.out });
      } else {
        print({ bytes: bytes.length, firstBytes: [...bytes.subarray(0, 4)] });
      }
      break;
    }
    case 'scan-config':
      print(await client.analysis.getThumbnailScanConfig());
      break;
    case 'scan-save': {
      const dirs = parseDirs();
      if (!dirs) throw new Error('scan-save requires --dirs (JSON array)');
      print(
        await client.analysis.saveThumbnailScanConfig({
          enabled: parseBool('enabled', false),
          cron: values.cron ?? '',
          dirs,
        }),
      );
      break;
    }
    case 'scan-preview':
      if (!values.cron) throw new Error('scan-preview requires --cron');
      print(
        await client.analysis.previewThumbnailCron({
          cron: values.cron,
          count: optionalInt('count'),
        }),
      );
      break;
    case 'scan-trigger':
      print(await client.analysis.triggerThumbnailScan({ dirs: parseDirs() }));
      break;
    case 'scan-run':
      print(await client.analysis.thumbnailScanRun(requiredInt('run-id')));
      break;
    case 'scan-failures':
      print(await client.analysis.thumbnailScanRunFailures(requiredInt('run-id')));
      break;
    case 'danmu-config':
      print(await client.danmu.getSourceConfig());
      break;
    case 'danmu-dandan-save':
      await client.danmu.saveDandanRelay({
        url: values.url ?? '',
        enabled: parseBool('enabled', true),
        priority: optionalInt('priority') ?? null,
      });
      print({ saved: 'dandan' });
      break;
    case 'danmu-fallback-save':
      if (!values.url) throw new Error('danmu-fallback-save requires --url');
      await client.danmu.saveFallbackServer({
        id: optionalInt('id') ?? null,
        name: values.name ?? null,
        url: values.url,
        enabled: parseBool('enabled', true),
      });
      print({ saved: 'fallback' });
      break;
    case 'danmu-fallback-delete':
      await client.danmu.deleteFallbackServer(requiredInt('id'));
      print({ deleted: requiredInt('id') });
      break;
    case 'danmu-account-save':
      await client.danmu.saveDandanAccount({
        appId: values['app-id'] ?? '',
        appSecret: values['app-secret'] ?? '',
        enabled: parseBool('enabled', false),
        priority: optionalInt('priority') ?? null,
      });
      print({ saved: 'dandan-account' });
      break;
    case 'danmu-preferred':
      await client.danmu.setDandanPreferred({
        officialPreferred: parseBool('official-preferred', true),
      });
      print({ saved: 'preferred' });
      break;
    case 'danmu-account-test':
      print(
        await client.danmu.testDandanAccount({
          appId: values['app-id'] ?? '',
          appSecret: values['app-secret'] ?? '',
          enabled: false,
          priority: null,
        }),
      );
      break;
    case 'update': {
      if (!values['download-url']) {
        throw new Error('update requires --download-url');
      }
      try {
        for await (const event of client.server.startUpdate({
          downloadUrl: values['download-url'],
          hash: values.hash,
          proxyUrl: values['proxy-url'],
        })) {
          print({ event: event.event, data: event.data, isStarted: event.isStarted });
        }
      } catch (error) {
        print({ error: (error as Error).message });
        process.exitCode = 1;
      }
      break;
    }
    case 'request':
      if (!values.path) throw new Error('request requires --path');
      print(
        await client.server.request(values.path, {
          method: values.method ?? 'GET',
          query: parseJsonArgument('query') as Record<string, unknown> | undefined,
          body: parseJsonArgument('body'),
        }),
      );
      break;
    default:
      help();
      throw new Error(`unknown command: ${command}`);
  }
}

main().catch((error: unknown) => {
  if (error instanceof Error) {
    const code = (error as { code?: number }).code;
    console.error(`${error.name}${code ? ` (${code})` : ''}: ${error.message}`);
  } else {
    console.error(String(error));
  }
  process.exit(1);
});
