/**
 * Session encryption. Each device makes a throwaway ECDH key pair; both derive
 * the same AES-256-GCM key, which the signaling server never sees.
 */
const subtle = () => {
  const api = globalThis.crypto?.subtle;
  if (!api) throw new Error('Encryption needs a secure (HTTPS) page.');
  return api;
};

export function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function createIdentity() {
  const pair = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const raw = new Uint8Array(await subtle().exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, pub: toBase64(raw) };
}

/** Returns the shared key and a short number both people can compare. */
export async function deriveSession(identity, peerPub) {
  const peerKey = await subtle().importKey(
    'raw', fromBase64(peerPub), { name: 'ECDH', namedCurve: 'P-256' }, false, [],
  );
  const shared = await subtle().deriveBits({ name: 'ECDH', public: peerKey }, identity.privateKey, 256);
  const material = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const encoder = new TextEncoder();
  // Binding both public keys means a swapped key changes the result on each side.
  const salt = encoder.encode([identity.pub, peerPub].sort().join('|'));
  const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode(info) });
  const key = await subtle().deriveKey(
    params('vault-drop/v2/key'), material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  const check = new Uint32Array(await subtle().deriveBits(params('vault-drop/v2/check'), material, 32))[0];
  const digits = String(check % 1_000_000).padStart(6, '0');
  return { key, checkCode: `${digits.slice(0, 3)} ${digits.slice(3)}` };
}

/** Output layout: 12-byte IV followed by the ciphertext. */
export async function seal(key, bytes) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return out;
}

export async function open(key, bytes) {
  return new Uint8Array(await subtle().decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12),
  ));
}
