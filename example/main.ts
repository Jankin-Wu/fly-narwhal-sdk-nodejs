/**
 * Minimal Node.js demo for @flynarwhal/sdk.
 *
 *   ./example/run.sh version --server-base-url https://nas:5365 --auth-code FNK2_...
 */
import { parseArgs } from 'node:util';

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

This SDK only calls the user's own FlyNarwhal server /api/** endpoints.

Usage: ./example/run.sh <command> [options]

Global options:
  --server-base-url <url>   FlyNarwhal server origin (env FLY_SERVER_BASE_URL)
  --auth-code <FNK2_...>    per-client code (env FLY_AUTH_CODE)
  --instance-id <id>        override the generated instance id
  --client-version <v>      sent as X-Client-Version

Commands:
  version                   GET /api/config/version
  activate [--label <s>]    POST /api/client/activate
  me                        GET /api/client/me
  status --guid <guid> [--type SEASON]
                            GET /api/analysis/status
  segments --episode <guid> GET /api/analysis/segments
  hardware                  GET /api/analysis/hardware-acceleration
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
