/**
 * WebCrypto primitives for the vault: PBKDF2-SHA256 -> AES-GCM-256.
 *
 * A bug in this file is a data-loss bug. Every change here needs a passing
 * round-trip test in crypto.test.ts, including a decrypt of a fixture produced
 * by the *previous* version of the code.
 */

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** OWASP's 2023 floor for PBKDF2-HMAC-SHA256. Recorded per-vault so it can rise. */
export const DEFAULT_ITERATIONS = 600_000
const SALT_BYTES = 16
const IV_BYTES = 12

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase, or the vault is corrupt.')
    this.name = 'WrongPassphraseError'
  }
}

/** AES-GCM ciphertext plus the nonce it was sealed with. Safe to store as-is. */
export interface Envelope {
  iv: string
  ciphertext: string
}

// Uint8Array<ArrayBuffer>, not the default Uint8Array<ArrayBufferLike>: WebCrypto's
// BufferSource excludes SharedArrayBuffer-backed views, and everything here is
// freshly allocated and therefore genuinely ArrayBuffer-backed.
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length))
}

export function newSalt(): string {
  return toBase64(randomBytes(SALT_BYTES))
}

export function toBase64(bytes: Uint8Array<ArrayBufferLike>): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * Stretch a passphrase into an AES-GCM key.
 *
 * NFKC-normalized so a passphrase typed with composed vs. decomposed accents
 * (á as one codepoint vs. a + combining acute) derives the same key — otherwise
 * a user on a different keyboard layout locks themselves out of their own vault.
 */
export async function deriveKey(
  passphrase: string,
  salt: string,
  iterations: number = DEFAULT_ITERATIONS,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: fromBase64(salt), iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    true, // extractable: the key is handed to chrome.storage.session, which
    // requires a structured-cloneable or raw form. See vault/session.ts.
    ['encrypt', 'decrypt'],
  )
}

export async function encryptJson(key: CryptoKey, data: unknown): Promise<Envelope> {
  const iv = randomBytes(IV_BYTES)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(JSON.stringify(data)),
  )
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) }
}

export async function decryptJson<T>(key: CryptoKey, envelope: Envelope): Promise<T> {
  let plaintext: ArrayBuffer
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.iv) },
      key,
      fromBase64(envelope.ciphertext),
    )
  } catch {
    // AES-GCM auth failure is indistinguishable from a wrong key, which is the
    // overwhelmingly likely cause. Don't leak which one it was.
    throw new WrongPassphraseError()
  }
  return JSON.parse(decoder.decode(plaintext)) as T
}

export async function exportKey(key: CryptoKey): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', key)))
}

export async function importKey(raw: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    fromBase64(raw),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  )
}
