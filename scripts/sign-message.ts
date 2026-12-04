// Signs one canonical message per stdin line and prints JSON results.
// Used by scripts/cross-language-sign.mjs; requires a white-box library.
import { createInterface } from 'node:readline';
import { loadWhiteboxSigner } from '../src/whitebox';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1];
  const prefixed = process.argv.find((value) => value.startsWith(`--${name}=`));
  return prefixed ? prefixed.slice(name.length + 3) : undefined;
}

async function main(): Promise<void> {
  const path = argument('path') ?? process.env.FLYWB_LIB;
  if (!path) {
    console.error('missing --path <whitebox library>');
    process.exit(2);
  }
  const libName = path.split(/[\\/]/).pop() ?? '';
  const signer = loadWhiteboxSigner({ mode: 'release', path, libName });
  if (!signer) throw new Error('signer unavailable');

  const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of reader) {
    if (!line) continue;
    const message = Buffer.from(line, 'base64').toString('utf8');
    console.log(JSON.stringify({ message: line, sig: signer.sign(message) }));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
