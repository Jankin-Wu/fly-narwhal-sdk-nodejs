import { hmacSha256Hex, md5Hex, randomHex } from './crypto';

type QueryMap = Record<string, unknown>;

export function buildDataJsonMd5(query?: QueryMap | null, bodyText?: string | null): string {
  if (bodyText !== undefined && bodyText !== null) {
    return md5Hex(bodyText);
  }
  if (query && Object.keys(query).length > 0) {
    const keys = Object.keys(query)
      .filter((key) => query[key] !== null && query[key] !== undefined)
      .sort();
    return md5Hex(keys.map((key) => `${key}=${String(query[key])}`).join('&'));
  }
  return md5Hex('');
}

export interface FnauthSignature {
  header: string;
  ts: string;
  nonce: string;
  dataJsonMd5: string;
  sig: string;
}

export function generateFnauth(options: {
  method: string;
  url: string;
  keyIdHex: string;
  signKey: Buffer;
  instanceId: string;
  query?: QueryMap | null;
  bodyText?: string | null;
  ts?: string;
  nonce?: string;
}): FnauthSignature {
  const nonce = options.nonce ?? randomHex(16);
  const ts = options.ts ?? Date.now().toString();
  const dataJsonMd5 = buildDataJsonMd5(options.query, options.bodyText);
  const message = [
    'FNK2',
    options.method.toUpperCase(),
    options.url,
    ts,
    nonce,
    dataJsonMd5,
    options.instanceId,
  ].join('_');
  const sig = hmacSha256Hex(options.signKey, message);
  return {
    header: `keyid=${options.keyIdHex}&ts=${ts}&nonce=${nonce}&sig=${sig}`,
    ts,
    nonce,
    dataJsonMd5,
    sig,
  };
}

export function buildFnwbMessage(options: {
  method: string;
  url: string;
  ts: string;
  nonce: string;
  dataJsonMd5: string;
  instanceId: string;
  fnauthSig: string;
}): string {
  return [
    'FNWB2',
    options.method.toUpperCase(),
    options.url,
    options.ts,
    options.nonce,
    options.dataJsonMd5,
    options.instanceId,
    options.fnauthSig,
  ].join('_');
}
