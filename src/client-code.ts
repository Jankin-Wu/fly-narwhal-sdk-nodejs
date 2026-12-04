import { FNK2_PREFIX } from './constants';
import { decodeBase64UrlNoPadding, deriveSignKey, sha256Hex } from './crypto';

export interface Fnk2Code {
  fullCode: string;
  secret: Buffer;
  keyIdHex: string;
  signKey: Buffer;
}

export function parseFnk2(code: string | null | undefined): Fnk2Code | null {
  if (!code || !code.startsWith(FNK2_PREFIX)) return null;
  try {
    const secret = decodeBase64UrlNoPadding(code.slice(FNK2_PREFIX.length));
    if (secret.length !== 32) return null;
    return {
      fullCode: code,
      secret,
      keyIdHex: sha256Hex(code),
      signKey: deriveSignKey(secret),
    };
  } catch {
    return null;
  }
}
