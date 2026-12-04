import {
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

export const HKDF_SALT = 'flynarwhal';
export const SIGN_KEY_INFO = 'flynarwhal_sign_v2';
export const RESPONSE_KEY_INFO_PREFIX = 'flynarwhal_resp_v2';

export function randomBytesBuffer(length: number): Buffer {
  return randomBytes(length);
}

export function randomHex(length: number): string {
  return randomBytes(length).toString('hex');
}

export function md5Hex(value: string): string {
  return createHash('md5').update(value, 'utf8').digest('hex');
}

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function deriveSignKey(secret: Buffer): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      secret,
      Buffer.from(HKDF_SALT),
      Buffer.from(SIGN_KEY_INFO),
      32,
    ),
  );
}

export function hmacSha256Hex(key: Buffer, message: string): string {
  return createHmac('sha256', key).update(message, 'utf8').digest('hex');
}

export function deriveResponseKey(signKey: Buffer, keyx: Buffer): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      signKey,
      Buffer.from(HKDF_SALT),
      Buffer.concat([Buffer.from(RESPONSE_KEY_INFO_PREFIX), keyx]),
      32,
    ),
  );
}

export function encodeBase64UrlNoPadding(bytes: Buffer): string {
  return bytes.toString('base64url');
}

export function decodeBase64UrlNoPadding(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

/**
 * Decrypts the v2 response envelope:
 * `[0x02][12-byte nonce][ciphertext][16-byte tag]`.
 */
export function decryptResponseEnvelope(
  payloadBase64Url: string,
  signKey: Buffer,
  keyx: Buffer,
): string {
  const payload = decodeBase64UrlNoPadding(payloadBase64Url);
  if (payload.length < 1 + 12 + 16) {
    throw new Error('Invalid FlyNarwhal encrypted payload');
  }
  if (payload[0] !== 2) {
    throw new Error('Only FNK2 (v2) encrypted responses are supported');
  }
  const nonce = payload.subarray(1, 13);
  const sealed = payload.subarray(13);
  const ciphertext = sealed.subarray(0, sealed.length - 16);
  const tag = sealed.subarray(sealed.length - 16);
  const key = deriveResponseKey(signKey, keyx);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
