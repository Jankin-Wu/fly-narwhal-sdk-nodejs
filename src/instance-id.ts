import { randomBytes } from 'node:crypto';

export function normalizeInstanceIdSegment(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.length > 0 ? normalized : 'unknown';
}

export function generateInstanceIdRandomHex(): string {
  return randomBytes(8).toString('hex');
}

export function buildInstanceId(options: {
  os: string;
  arch: string;
  randomHex: string;
  client?: string;
}): string {
  return `${normalizeInstanceIdSegment(options.os)}-${normalizeInstanceIdSegment(
    options.arch,
  )}-${options.client ?? 'fn'}-${options.randomHex}`;
}

export function generateInstanceId(options: { os: string; arch: string; client?: string }): string {
  return buildInstanceId({
    ...options,
    randomHex: generateInstanceIdRandomHex(),
  });
}

export function resolveHostEnvironment(): { os: string; arch: string } {
  const os =
    process.platform === 'darwin'
      ? 'macos'
      : process.platform === 'win32'
        ? 'windows'
        : process.platform;
  return { os, arch: process.arch === 'arm64' ? 'arm64' : 'x64' };
}

export function resolveWhiteboxTarget(options: { os?: string; arch?: string } = {}): string {
  const host = resolveHostEnvironment();
  const rawOs = (options.os ?? host.os).toLowerCase();
  const os =
    rawOs === 'macos' || rawOs === 'darwin'
      ? 'darwin'
      : rawOs === 'windows' || rawOs === 'win32'
        ? 'windows'
        : rawOs;
  const rawArch = (options.arch ?? host.arch).toLowerCase();
  const arch =
    rawArch === 'aarch64' || rawArch === 'arm64'
      ? 'arm64'
      : rawArch === 'x64' || rawArch === 'amd64' || rawArch === 'x86_64'
        ? 'x64'
        : rawArch;
  return `${os}-${arch}`;
}
