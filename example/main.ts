/**
 * Minimal Node.js demo for @flynarwhal/sdk.
 *
 *   ./example/run.sh version --base-url https://nas:5666 --auth-code FNK2_...
 *   ./example/run.sh libraries ...
 */
import { parseArgs } from 'node:util';

import { FlyNarwhalClient } from '../src/index';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'base-url': { type: 'string' },
    'server-base-url': { type: 'string' },
    'auth-code': { type: 'string' },
    token: { type: 'string' },
    'instance-id': { type: 'string' },
    'client-version': { type: 'string' },
    label: { type: 'string' },
    username: { type: 'string' },
    password: { type: 'string' },
    ancestor: { type: 'string' },
    page: { type: 'string' },
    'page-size': { type: 'string' },
    q: { type: 'string' },
    item: { type: 'string' },
    media: { type: 'string' },
    episode: { type: 'string' },
    path: { type: 'string' },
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

function help(): void {
  console.log(`FlyNarwhal SDK demo (build mode is chosen at build time; default release)

Usage: ./example/run.sh <command> [options]

Global options:
  --base-url <url>          NAS origin (env FLY_BASE_URL)
  --server-base-url <url>   FlyNarwhal /api origin (defaults to base-url)
  --auth-code <FNK2_...>    per-client code (env FLY_AUTH_CODE)
  --token <token>           fnOS session token (env FLY_TOKEN)
  --instance-id <id>        override the generated instance id
  --client-version <v>      sent as X-Client-Version

Commands:
  version                   GET /api/config/version
  activate [--label <s>]    POST /api/client/activate
  me                        GET /api/client/me
  login --username --password
  userinfo                  GET /v/api/v1/user/info
  libraries                 GET /v/api/v1/mediadb/list
  items [--ancestor g] [--page n] [--page-size n]
  search --q <text>         GET /v/api/v1/search/list
  play-info --item <guid> [--media <guid>]
  segments --episode <guid> GET /api/analysis/segments
  request --path <path> [--method GET] [--query <json>] [--body <json>]
`);
}

async function main(): Promise<void> {
  if (command === 'help' || command === '--help' || command === '-h') {
    help();
    return;
  }

  const baseUrl = values['base-url'] ?? process.env.FLY_BASE_URL;
  if (!baseUrl) throw new Error('missing --base-url (or FLY_BASE_URL)');

  const client = await FlyNarwhalClient.create({
    baseUrl,
    serverBaseUrl: values['server-base-url'],
    authCode: values['auth-code'] ?? process.env.FLY_AUTH_CODE ?? '',
    token: values.token ?? process.env.FLY_TOKEN ?? '',
    instanceId: values['instance-id'],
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
    case 'login': {
      if (!values.username || !values.password) {
        throw new Error('login requires --username and --password');
      }
      print(await client.media.login({ username: values.username, password: values.password }));
      break;
    }
    case 'userinfo':
      print(await client.media.userInfo());
      break;
    case 'libraries':
      print(await client.media.mediaDbList());
      break;
    case 'items':
      print(
        await client.media.itemList({
          ancestorGuid: values.ancestor,
          page: values.page ? Number(values.page) : undefined,
          pageSize: values['page-size'] ? Number(values['page-size']) : undefined,
        }),
      );
      break;
    case 'search':
      if (!values.q) throw new Error('search requires --q');
      print(await client.media.search(values.q));
      break;
    case 'play-info':
      if (!values.item) throw new Error('play-info requires --item');
      print(await client.media.playInfo({ itemGuid: values.item, mediaGuid: values.media }));
      break;
    case 'segments':
      if (!values.episode) throw new Error('segments requires --episode');
      print(await client.analysis.segments(values.episode));
      break;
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
