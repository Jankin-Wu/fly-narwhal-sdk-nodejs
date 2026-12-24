import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  FlyNarwhalClient,
  buildInstanceId,
  generateInstanceId,
  generateInstanceIdRandomHex,
  normalizeChipModelSegment,
  parseOsReleaseId,
  resolveHostProjectName,
  resolveInstanceIdDeviceSegment,
  resolveInstanceIdEnvironment,
  resolveInstanceIdPlatformSegment,
  shortMachineId,
} from '../dist/src/index.js';

test('normalizes Apple silicon and Intel chip names', () => {
  assert.equal(normalizeChipModelSegment('Apple M4 Pro'), 'm4pro');
  assert.equal(normalizeChipModelSegment('Apple M2 Ultra'), 'm2ultra');
  assert.equal(normalizeChipModelSegment('Apple M3 Max'), 'm3max');
  assert.equal(normalizeChipModelSegment('Apple M1'), 'm1');
  assert.equal(
    normalizeChipModelSegment('Intel(R) Core(TM) i9-9880H CPU @ 2.30GHz'),
    'i99880h',
  );
  assert.equal(
    normalizeChipModelSegment('Intel(R) Core(TM) i7 9750H CPU @ 2.60GHz'),
    'i79750h',
  );
  assert.equal(normalizeChipModelSegment('Intel(R) Xeon(R) W-2145 CPU'), 'xeon');
  assert.equal(normalizeChipModelSegment(''), null);
  assert.equal(normalizeChipModelSegment('Virtual CPU'), null);
});

test('resolves the macOS hardware model and chip model', () => {
  const environment = resolveInstanceIdEnvironment({
    os: 'macos',
    arch: 'arm64',
    chipBrand: 'Apple M4 Pro',
    modelIdentifier: 'Mac16,8',
  });

  assert.equal(environment.arch, 'arm64');
  assert.equal(environment.deviceSegment, 'mac');
  assert.equal(environment.platformSegment, 'm4pro');
  assert.equal(environment.machineSegment, null);
});

test('falls back to the OS name and arch when macOS values are missing', () => {
  const environment = resolveInstanceIdEnvironment({
    os: 'macos',
    arch: 'arm64',
    chipBrand: 'Virtual CPU',
    modelIdentifier: '',
  });

  assert.equal(environment.deviceSegment, 'macos');
  assert.equal(environment.platformSegment, 'arm64');
});

test('uses the normalized device name on Windows', () => {
  const environment = resolveInstanceIdEnvironment({
    os: 'windows',
    arch: 'x64',
    localHostname: 'VA6J500',
  });

  assert.equal(environment.deviceSegment, 'windows');
  assert.equal(environment.platformSegment, 'va6j500');
});

test('Windows falls back to the arch when the device name is blank', () => {
  const environment = resolveInstanceIdEnvironment({
    os: 'windows',
    arch: 'x64',
    localHostname: '   ',
  });

  assert.equal(environment.platformSegment, 'x64');
});

test('uses the distribution id and machine id on Linux', () => {
  const environment = resolveInstanceIdEnvironment({
    os: 'linux',
    arch: 'arm64',
    chipBrand: 'Apple M4 Pro',
    localHostname: 'VA6J500',
    modelIdentifier: 'Mac16,8',
    distribution: 'Ubuntu',
    machineId: 'A1B2C3D4E5F6A7B8C9D0E1F2A3B4C5D6',
  });

  assert.equal(environment.deviceSegment, 'ubuntu');
  assert.equal(environment.platformSegment, null);
  assert.equal(environment.machineSegment, 'a1b2c3d4');
});

test('Linux falls back to the OS name without a distribution', () => {
  const environment = resolveInstanceIdEnvironment({
    os: 'linux',
    arch: 'x64',
    distribution: '   ',
    machineId: '',
  });

  assert.equal(environment.deviceSegment, 'linux');
  assert.equal(environment.platformSegment, null);
  assert.equal(environment.machineSegment, null);
});

test('keeps only the macOS model family', () => {
  assert.equal(
    resolveInstanceIdDeviceSegment({ os: 'macos', modelIdentifier: 'Mac16,8' }),
    'mac',
  );
  assert.equal(
    resolveInstanceIdDeviceSegment({ os: 'macos', modelIdentifier: 'MacBookPro18,3' }),
    'macbookpro',
  );
  assert.equal(
    resolveInstanceIdDeviceSegment({ os: 'macos', modelIdentifier: null }),
    'macos',
  );
  assert.equal(
    resolveInstanceIdDeviceSegment({ os: 'windows', modelIdentifier: 'Mac16,8' }),
    'windows',
  );
});

test('uses the Linux distribution id', () => {
  assert.equal(resolveInstanceIdDeviceSegment({ os: 'linux', distribution: 'Ubuntu' }), 'ubuntu');
  assert.equal(
    resolveInstanceIdDeviceSegment({ os: 'linux', distribution: 'opensuse-tumbleweed' }),
    'opensusetumbleweed',
  );
  assert.equal(resolveInstanceIdDeviceSegment({ os: 'linux', distribution: null }), 'linux');
});

test('platform segments follow the OS rules', () => {
  assert.equal(
    resolveInstanceIdPlatformSegment({
      os: 'linux',
      arch: 'x64',
      chipBrand: 'Apple M4 Pro',
      hostName: 'VA6J500',
    }),
    null,
  );
  assert.equal(
    resolveInstanceIdPlatformSegment({ os: 'windows', arch: 'x64', hostName: 'VA6J500' }),
    'va6j500',
  );
  assert.equal(
    resolveInstanceIdPlatformSegment({ os: 'macos', arch: 'arm64', chipBrand: 'Apple M4 Pro' }),
    'm4pro',
  );
  assert.equal(
    resolveInstanceIdPlatformSegment({ os: 'macos', arch: 'arm64', chipBrand: 'Virtual CPU' }),
    'arm64',
  );
});

test('builds ids with device, platform and machine segments', () => {
  assert.equal(
    buildInstanceId({
      deviceSegment: 'ubuntu',
      platformSegment: 'x64',
      machineSegment: '1a2b3c4d',
      randomHex: 'f883ab',
      client: 'hostapp',
    }),
    'ubuntu-x64-1a2b3c4d-hostapp-f883ab',
  );
  assert.equal(
    buildInstanceId({
      deviceSegment: 'ubuntu',
      machineSegment: '1a2b3c4d',
      randomHex: 'f883ab',
      client: 'hostapp',
    }),
    'ubuntu-1a2b3c4d-hostapp-f883ab',
  );
  assert.equal(
    buildInstanceId({
      deviceSegment: 'ubuntu',
      randomHex: 'f883ab',
      client: 'hostapp',
    }),
    'ubuntu-hostapp-f883ab',
  );
});

test('accepts a custom client segment and normalizes it', () => {
  assert.equal(
    buildInstanceId({
      deviceSegment: 'mac',
      platformSegment: 'm4pro',
      randomHex: 'f883ab',
      client: 'My App',
    }),
    'mac-m4pro-myapp-f883ab',
  );
  assert.equal(
    buildInstanceId({
      deviceSegment: 'mac',
      platformSegment: 'm4pro',
      randomHex: 'f883ab',
      client: 'fn',
    }),
    'mac-m4pro-fn-f883ab',
  );
  assert.equal(
    buildInstanceId({
      deviceSegment: 'mac',
      platformSegment: 'm4pro',
      randomHex: 'f883ab',
      client: '   ',
    }),
    'mac-m4pro-unknown-f883ab',
  );
});

test('generates ids with a six-character lowercase hex tail', () => {
  const id = generateInstanceId({
    deviceSegment: 'mac',
    platformSegment: 'm4pro',
    client: 'hostapp',
  });
  assert.match(id, /^mac-m4pro-hostapp-[0-9a-f]{6}$/);
  assert.match(generateInstanceIdRandomHex(), /^[0-9a-f]{6}$/);
});

test('resolves the nearest host package name', (t) => {
  const projectDirectory = mkdtempSync(join(tmpdir(), 'flynarwhal-host-'));
  const nestedDirectory = join(projectDirectory, 'packages', 'feature');
  mkdirSync(nestedDirectory, { recursive: true });
  writeFileSync(
    join(projectDirectory, 'package.json'),
    JSON.stringify({ name: '@acme/My Host-App' }),
  );
  t.after(() => rmSync(projectDirectory, { recursive: true, force: true }));

  assert.equal(
    resolveHostProjectName({ startDirectory: nestedDirectory }),
    'myhostapp',
  );
});

test('falls back to the starting directory name without package.json', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'flynarwhal-no-package-'));
  const projectDirectory = join(root, 'My Host App');
  mkdirSync(projectDirectory);
  t.after(() => rmSync(root, { recursive: true, force: true }));

  assert.equal(
    resolveHostProjectName({ startDirectory: projectDirectory }),
    'myhostapp',
  );
});

test('client uses the host package name when instanceIdClient is blank', async (t) => {
  const previousDirectory = process.cwd();
  const projectDirectory = mkdtempSync(join(tmpdir(), 'flynarwhal-client-host-'));
  writeFileSync(
    join(projectDirectory, 'package.json'),
    JSON.stringify({ name: '@acme/My Host-App' }),
  );
  process.chdir(projectDirectory);
  t.after(() => {
    process.chdir(previousDirectory);
    rmSync(projectDirectory, { recursive: true, force: true });
  });

  const client = await FlyNarwhalClient.create({
    serverBaseUrl: 'http://localhost:5365',
    mode: 'dev',
    instanceIdClient: '   ',
  });
  t.after(() => client.close());

  assert.match(client.instanceId, /-myhostapp-[0-9a-f]{6}$/);
});

test('parses the distribution id from os-release', () => {
  assert.equal(parseOsReleaseId('ID=ubuntu\nNAME="Ubuntu"'), 'ubuntu');
  assert.equal(parseOsReleaseId('ID_LIKE="arch fedora"\nNAME="Arch Linux"'), 'arch');
  assert.equal(parseOsReleaseId('NAME="Arch Linux"'), 'Arch Linux');
  assert.equal(parseOsReleaseId('# comment\n'), null);
});

test('shortens machine ids to eight lowercase alphanumerics', () => {
  assert.equal(shortMachineId('A1B2-C3D4E5F6A7B8'), 'a1b2c3d4');
  assert.equal(shortMachineId('abc'), 'abc');
  assert.equal(shortMachineId('---'), null);
  assert.equal(shortMachineId(null), null);
});
