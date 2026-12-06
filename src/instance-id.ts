import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, dirname, join, parse, resolve } from 'node:path';

/** Length of the random tail appended to every instance id. */
export const INSTANCE_ID_RANDOM_HEX_LENGTH = 6;

/** Number of machine-id characters kept in the Linux instance id. */
export const INSTANCE_ID_MACHINE_ID_LENGTH = 8;

export function normalizeInstanceIdSegment(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.length > 0 ? normalized : 'unknown';
}

function normalizeClientSegment(value: string): string {
  return normalizeInstanceIdSegment(value.trim());
}

/**
 * Resolves the host project name from the nearest package.json, searching from
 * [startDirectory] toward the filesystem root. Scoped npm names use their
 * unscoped final component (`@acme/my-app` -> `myapp`). When no package name is
 * available, the starting directory name is used.
 */
export function resolveHostProjectName(
  options: { startDirectory?: string } = {},
): string {
  const startDirectory = resolve(options.startDirectory ?? process.cwd());
  const root = parse(startDirectory).root;
  let directory = startDirectory;

  while (true) {
    try {
      const packageJson = JSON.parse(
        readFileSync(join(directory, 'package.json'), 'utf8'),
      ) as { name?: unknown };
      if (typeof packageJson.name === 'string' && packageJson.name.trim()) {
        const rawName = packageJson.name.trim();
        const projectName = rawName.slice(rawName.lastIndexOf('/') + 1);
        return normalizeInstanceIdSegment(projectName);
      }
    } catch {
      // Missing or invalid package.json: continue with the parent directory.
    }

    if (directory === root) break;
    directory = dirname(directory);
  }

  return normalizeInstanceIdSegment(basename(startDirectory));
}

/** Random tail of an instance id: six lowercase hex characters. */
export function generateInstanceIdRandomHex(): string {
  return randomBytes(INSTANCE_ID_RANDOM_HEX_LENGTH / 2).toString('hex');
}

/** Builds `<device>[-<platform>][-<machine>]-<client>-<randomHex>`. */
export function buildInstanceId(options: {
  deviceSegment: string;
  platformSegment?: string | null;
  machineSegment?: string | null;
  randomHex: string;
  client: string;
}): string {
  const segments = [normalizeInstanceIdSegment(options.deviceSegment)];
  const platform = options.platformSegment?.trim();
  if (platform) segments.push(normalizeInstanceIdSegment(platform));
  const machine = options.machineSegment?.trim();
  if (machine) segments.push(normalizeInstanceIdSegment(machine));
  segments.push(normalizeClientSegment(options.client), options.randomHex);
  return segments.join('-');
}

/** Generates an id with a fresh random tail. */
export function generateInstanceId(options: {
  deviceSegment: string;
  platformSegment?: string | null;
  machineSegment?: string | null;
  client: string;
}): string {
  return buildInstanceId({
    ...options,
    randomHex: generateInstanceIdRandomHex(),
  });
}

export interface InstanceIdEnvironment {
  os: string;
  arch: string;
  deviceSegment: string;
  platformSegment: string | null;
  machineSegment: string | null;
}

/**
 * Derives the instance id segments from the current process.
 *
 * The device segment is the hardware model family on macOS (`Mac16,8` ->
 * `mac`), the distribution id on Linux (`ubuntu`, `arch`) and the OS name on
 * Windows. The platform segment is the normalized chip model on macOS
 * (`Apple M4 Pro` -> `m4pro`) and the normalized device name on Windows; Linux
 * has no platform segment. The machine segment exists only on Linux and
 * carries the short `/etc/machine-id`.
 *
 * Every option is an injection point for tests; each falls back to the live
 * system value when omitted.
 */
export function resolveInstanceIdEnvironment(
  options: {
    os?: string;
    arch?: string;
    chipBrand?: string;
    localHostname?: string;
    modelIdentifier?: string;
    distribution?: string;
    machineId?: string;
  } = {},
): InstanceIdEnvironment {
  const host = resolveHostEnvironment();
  const os = options.os ?? host.os;
  const arch = options.arch ?? host.arch;
  const isMac = os === 'macos';
  const isLinux = os === 'linux';
  return {
    os,
    arch,
    deviceSegment: resolveInstanceIdDeviceSegment({
      os,
      modelIdentifier: isMac
        ? (options.modelIdentifier ?? readMacModelIdentifier())
        : options.modelIdentifier,
      distribution: isLinux
        ? (options.distribution ?? readLinuxDistributionId())
        : options.distribution,
    }),
    platformSegment: resolveInstanceIdPlatformSegment({
      os,
      arch,
      chipBrand: isMac ? (options.chipBrand ?? readMacChipBrandString()) : options.chipBrand,
      hostName: options.localHostname ?? hostname(),
    }),
    machineSegment: isLinux
      ? shortMachineId(options.machineId ?? readLinuxMachineId())
      : null,
  };
}

/**
 * Picks the first segment: the hardware model family on macOS, the
 * distribution id on Linux, the OS name elsewhere or when unavailable.
 */
export function resolveInstanceIdDeviceSegment(options: {
  os: string;
  modelIdentifier?: string | null;
  distribution?: string | null;
}): string {
  if (options.os === 'linux') {
    const id = options.distribution?.trim();
    return id ? normalizeInstanceIdSegment(id) : options.os;
  }
  if (options.os !== 'macos') return options.os;
  const model = options.modelIdentifier?.trim();
  if (!model) return options.os;
  const base = model.split(',')[0].trim().replace(/\d+$/, '').trim();
  return base ? normalizeInstanceIdSegment(base) : options.os;
}

/**
 * Picks the platform segment: the normalized chip model on macOS, the
 * normalized device name on Windows, and the CPU architecture elsewhere or
 * when the preferred value is unavailable. Linux returns null.
 */
export function resolveInstanceIdPlatformSegment(options: {
  os: string;
  arch: string;
  chipBrand?: string | null;
  hostName?: string | null;
}): string | null {
  if (options.os === 'linux') return null;
  if (options.os === 'windows') {
    const name = options.hostName?.trim();
    if (name) return normalizeInstanceIdSegment(name);
  }
  if (options.os !== 'macos' || options.chipBrand == null) return options.arch;
  const chip = normalizeChipModelSegment(options.chipBrand);
  return chip ?? options.arch;
}

/**
 * Compresses a chip brand string into an instance-id segment:
 * `Apple M4 Pro` -> `m4pro`, `Intel(R) Core(TM) i9-9880H CPU @ 2.30GHz` ->
 * `i99880h`. Returns null when nothing recognizable can be extracted.
 */
export function normalizeChipModelSegment(brand: string): string | null {
  const lower = brand.toLowerCase();

  // Apple silicon: `apple m4 pro` / `apple m2 ultra` / `apple m1`.
  const apple = /apple\s+m(\d{1,2})\s*(pro|max|ultra)?/.exec(lower);
  if (apple) return `m${apple[1]}${apple[2] ?? ''}`;

  // Intel Core: `i9-9880h`, `i7 9750h`, `i5-8257u`.
  const core = /\bi([3579])[-\s]?([a-z0-9]{3,6})\b/.exec(lower);
  if (core) return `i${core[1]}${core[2]}`;

  for (const family of ['xeon', 'pentium', 'celeron', 'intel']) {
    if (lower.includes(family)) return family;
  }
  return null;
}

/**
 * Reads the Linux distribution id from os-release (`ID=ubuntu`, `ID=arch`,
 * ...), falling back to the first `ID_LIKE` value and then `NAME`.
 */
export function readLinuxDistributionId(): string | null {
  for (const path of ['/etc/os-release', '/usr/lib/os-release']) {
    try {
      const id = parseOsReleaseId(readFileSync(path, 'utf8'));
      if (id) return id;
    } catch {
      // Missing or unreadable file: try the next path.
    }
  }
  return null;
}

/** Picks the distribution id out of os-release content. */
export function parseOsReleaseId(content: string): string | null {
  const values = parseOsRelease(content);
  const id =
    values.get('ID') ??
    values.get('ID_LIKE')?.trim().split(/\s+/)[0] ??
    values.get('NAME');
  const trimmed = id?.trim();
  return trimmed ? trimmed : null;
}

function parseOsRelease(content: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;
    let value = trimmed.slice(separator + 1).trim();
    if (value.length >= 2) {
      const quotedWith = value[0];
      if ((quotedWith === '"' || quotedWith === "'") && value.endsWith(quotedWith)) {
        value = value.slice(1, -1);
      }
    }
    values.set(trimmed.slice(0, separator).trim(), value);
  }
  return values;
}

/** Reads the system machine id (`/etc/machine-id`, then the legacy dbus file). */
export function readLinuxMachineId(): string | null {
  for (const path of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      const value = readFileSync(path, 'utf8').trim();
      if (value) return value;
    } catch {
      // Missing or unreadable file: try the next path.
    }
  }
  return null;
}

/** Shortens a machine id to eight lowercase alphanumerics. */
export function shortMachineId(machineId: string | null | undefined): string | null {
  if (!machineId) return null;
  const normalized = machineId.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normalized) return null;
  return normalized.slice(0, INSTANCE_ID_MACHINE_ID_LENGTH);
}

/** Reads `hw.model` on macOS, e.g. `Mac16,8`. */
export function readMacModelIdentifier(): string | null {
  return readSysctlString('hw.model');
}

/** Reads `machdep.cpu.brand_string` on macOS, e.g. `Apple M4 Pro`. */
export function readMacChipBrandString(): string | null {
  return readSysctlString('machdep.cpu.brand_string');
}

function readSysctlString(key: string): string | null {
  try {
    const value = execFileSync('sysctl', ['-n', key], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return value || null;
  } catch {
    return null;
  }
}

export function resolveHostEnvironment(): { os: string; arch: string } {
  const os =
    process.platform === 'darwin'
      ? 'macos'
      : process.platform === 'win32'
        ? 'windows'
        : process.platform;
  const arch =
    process.arch === 'arm64'
      ? 'arm64'
      : process.arch === 'ia32' || process.arch === 'arm'
        ? process.arch
        : 'x64';
  return { os, arch };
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
