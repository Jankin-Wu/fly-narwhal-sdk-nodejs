#!/usr/bin/env node
/**
 * Cross-language white-box check:
 *   1. sign the same canonical messages with the Dart and Node SDKs;
 *   2. require byte-identical signatures;
 *   3. optionally verify each signature with the local flynarwhal-wb daemon.
 *
 * Both SDKs must already be built in release mode for the host target. This
 * repository carries the white-box libraries; the Flutter repository is read
 * from FLY_SDK_FLUTTER_DIR (default: a sibling checkout).
 *
 *   node scripts/cross-language-sign.mjs
 *   node scripts/cross-language-sign.mjs --os darwin --arch arm64
 *   FLY_SDK_FLUTTER_DIR=/path/to/fly-narwhal-sdk-flutter \
 *     node scripts/cross-language-sign.mjs
 *   FLYWB_VERIFIER=/path/to/flynarwhal-wb node scripts/cross-language-sign.mjs
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const flutterDir = path.resolve(
  argument('flutter-dir') ??
    process.env.FLY_SDK_FLUTTER_DIR ??
    path.join(repoRoot, '..', 'fly-narwhal-sdk-flutter'),
);

function argument(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1];
  const prefixed = process.argv.find((value) => value.startsWith(`--${name}=`));
  return prefixed ? prefixed.slice(name.length + 3) : undefined;
}

function hostTarget() {
  const osName =
    process.platform === 'darwin'
      ? 'darwin'
      : process.platform === 'win32'
        ? 'windows'
        : 'linux';
  return `${osName}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
}

function libNameFor(target) {
  if (target.startsWith('darwin-')) return 'libfly_narwhal_wb.dylib';
  if (target.startsWith('windows-')) return 'fly_narwhal_wb.dll';
  return 'libfly_narwhal_wb.so';
}

function buildMessages() {
  const ts = Date.now().toString();
  const instanceId = 'macos-arm64-fn-0123456789abcdef';
  const messages = [];
  for (let index = 0; index < 20; index++) {
    const method = index % 2 === 0 ? 'GET' : 'POST';
    const url = index % 3 === 0 ? '/api/analysis/segments' : '/api/config/version';
    const nonce = randomBytes(16).toString('hex');
    const dataJsonMd5 = randomBytes(16).toString('hex');
    const fnauthSig = randomBytes(32).toString('hex');
    messages.push({
      method,
      url,
      ts,
      nonce,
      dataJsonMd5,
      instanceId,
      fnauthSig,
      canonical: [
        'FNWB2',
        method,
        url,
        ts,
        nonce,
        dataJsonMd5,
        instanceId,
        fnauthSig,
      ].join('_'),
    });
  }
  return messages;
}

function runSigner(command, args, cwd, input) {
  const output = execFileSync(command, args, {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  return output
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function locateVerifier() {
  // Only use an explicit verifier: the local flynarwhal-wb build is tied to the
  // secret it was generated with, which may differ from the CI-built library.
  const explicit = process.env.FLYWB_VERIFIER;
  if (!explicit) return null;
  return fs.existsSync(explicit) ? explicit : null;
}

function verifyWithDaemon(verifier, messages, signatures) {
  return new Promise((resolve, reject) => {
    const child = spawn(verifier, ['--daemon'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const lines = stdout.trim().split('\n').filter(Boolean);
      if (code !== 0) {
        reject(new Error(`verifier exited ${code}: ${stderr.trim()}`));
        return;
      }
      if (lines.length < messages.length) {
        reject(
          new Error(
            `verifier produced ${lines.length}/${messages.length} responses: ${stdout.trim()}`,
          ),
        );
        return;
      }
      const failures = [];
      lines.forEach((line, index) => {
        if (line.trim() !== 'OK') failures.push(`${index}: ${line.trim()}`);
      });
      resolve(failures);
    });
    for (let index = 0; index < messages.length; index++) {
      const message = messages[index];
      child.stdin.write(
        [
          'WB2',
          message.method,
          message.url,
          message.ts,
          message.nonce,
          message.dataJsonMd5,
          message.instanceId,
          message.fnauthSig,
          signatures[index],
        ].join('\t') + '\n',
      );
    }
    child.stdin.end();
  });
}

async function main() {
  const target =
    argument('target') ??
    `${argument('os') ?? 'auto'}-${argument('arch') ?? 'auto'}`;
  const resolvedTarget =
    target === 'auto-auto'
      ? hostTarget()
      : target.replace('auto-', `${hostTarget().split('-')[0]}-`).replace('-auto', `-${hostTarget().split('-')[1]}`);

  const lib = path.join(repoRoot, 'whitebox', resolvedTarget, libNameFor(resolvedTarget));
  if (!fs.existsSync(lib)) {
    throw new Error(`white-box library missing: ${lib}`);
  }
  const nodeEntry = path.join(repoRoot, 'dist', 'scripts', 'sign-message.js');
  if (!fs.existsSync(nodeEntry)) {
    throw new Error('Node SDK is not built. Run `npm run build:release` first.');
  }
  if (!fs.existsSync(path.join(flutterDir, 'tool', 'sign_message.dart'))) {
    throw new Error(
      `Flutter SDK not found at ${flutterDir}; set FLY_SDK_FLUTTER_DIR or pass --flutter-dir.`,
    );
  }

  const messages = buildMessages();
  const input = `${messages.map((message) => Buffer.from(message.canonical).toString('base64')).join('\n')}\n`;

  console.log(`Signing ${messages.length} messages with ${resolvedTarget}...`);
  const dartResults = runSigner(
    'dart',
    ['run', 'tool/sign_message.dart', '--path', lib],
    flutterDir,
    input,
  );
  const nodeResults = runSigner(
    process.execPath,
    [nodeEntry, '--path', lib],
    repoRoot,
    input,
  );

  if (dartResults.length !== messages.length || nodeResults.length !== messages.length) {
    throw new Error(
      `unexpected result count: dart=${dartResults.length} node=${nodeResults.length} expected=${messages.length}`,
    );
  }

  const failures = [];
  for (let index = 0; index < messages.length; index++) {
    if (dartResults[index].sig !== nodeResults[index].sig) {
      failures.push(
        `${index}: dart=${dartResults[index].sig} node=${nodeResults[index].sig}`,
      );
    }
  }
  if (failures.length > 0) {
    console.error(`Cross-language mismatch:\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log('Dart and Node signatures are byte-identical.');

  const verifier = locateVerifier();
  if (!verifier) {
    console.log('FLYWB_VERIFIER not set (or missing); skipped server-side verification.');
    return;
  }
  const daemonFailures = await verifyWithDaemon(
    verifier,
    messages,
    dartResults.map((result) => result.sig),
  );
  if (daemonFailures.length > 0) {
    console.error(`Verifier rejected signatures:\n${daemonFailures.join('\n')}`);
    process.exit(1);
  }
  console.log(`Verifier accepted all ${messages.length} signatures (${path.basename(verifier)}).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
