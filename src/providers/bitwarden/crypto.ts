// Bitwarden's client-side encryption, as far as Secrets Manager needs it. This is
// the service's own format, not an extra layer. See doc/bitwarden-secret-manager.md.

type Bytes = Uint8Array<ArrayBuffer>;

export interface SymmetricKey {
  enc: CryptoKey;
  mac: CryptoKey;
}

export interface AccessToken {
  clientId: string;
  clientSecret: string;
  /** Decrypts the organization key that the server returns at sign-in. */
  key: SymmetricKey;
}

const TOKEN_FORMAT = /^0\.([0-9a-fA-F-]{36})\.([^.:\s]+):([A-Za-z0-9+/]+={0,2})$/;

const utf8 = (text: string) => new TextEncoder().encode(text) as Bytes;

export function fromBase64(text: string): Bytes {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64(bytes: Bytes): string {
  let binary = '';
  bytes.forEach((byte) => binary += String.fromCharCode(byte));
  return btoa(binary);
}

function concat(a: Bytes, b: Bytes): Bytes {
  const result = new Uint8Array(a.length + b.length);
  result.set(a);
  result.set(b, a.length);
  return result;
}

function importHmac(key: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await importHmac(key), data));
}

/** A 64 byte key is an AES-256 key followed by a MAC key. */
export async function importKey(bytes: Bytes): Promise<SymmetricKey> {
  if (bytes.length !== 64) {
    throw new Error('Unsupported Bitwarden key type');
  }
  return {
    enc: await crypto.subtle.importKey('raw', bytes.slice(0, 32), 'AES-CBC', false, ['encrypt', 'decrypt']),
    mac: await importHmac(bytes.slice(32)),
  };
}

export async function parseAccessToken(token: string): Promise<AccessToken> {
  const match = TOKEN_FORMAT.exec(token.trim());
  const seed = match && fromBase64(match[3]);
  if (!match || !seed || seed.length !== 16) {
    throw new Error('This is not a Bitwarden access token');
  }
  const prk = await hmac(utf8('bitwarden-accesstoken'), seed);
  // HKDF-Expand only; Web Crypto's HKDF would run the Extract step again.
  const info = utf8('sm-access-token');
  const first = await hmac(prk, concat(info, new Uint8Array([1])));
  const second = await hmac(prk, concat(first, concat(info, new Uint8Array([2]))));
  return { clientId: match[1], clientSecret: match[2], key: await importKey(concat(first, second)) };
}

// Encrypted strings are "2.<iv>|<data>|<mac>": AES-256-CBC, HMAC-SHA256 over iv and data.

export async function encrypt(text: string, key: SymmetricKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key.enc, utf8(text)));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key.mac, concat(iv, data)));
  return `2.${toBase64(iv)}|${toBase64(data)}|${toBase64(mac)}`;
}

export async function decrypt(encrypted: string, key: SymmetricKey): Promise<string> {
  const match = /^2\.([^|]+)\|([^|]+)\|([^|]+)$/.exec(encrypted);
  if (!match) {
    throw new Error('Unsupported Bitwarden encryption format; the extension may need an update');
  }
  const [iv, data, mac] = match.slice(1).map(fromBase64);
  if (!await crypto.subtle.verify('HMAC', key.mac, mac, concat(iv, data))) {
    throw new Error('Cannot decrypt Bitwarden data: integrity check failed');
  }
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key.enc, data));
}
