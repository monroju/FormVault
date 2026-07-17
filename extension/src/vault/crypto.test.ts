import { describe, expect, it } from 'vitest'
import {
  decryptJson,
  deriveKey,
  encryptJson,
  exportKey,
  fromBase64,
  importKey,
  newSalt,
  toBase64,
  WrongPassphraseError,
  type Envelope,
} from './crypto'

// A bug in this file's subject is a data-loss bug (CLAUDE.md, Testing Notes).
// Iterations are dropped to keep the suite fast; the KDF is the same either way.
const FAST = 1_000
const PASSPHRASE = 'correct horse battery staple'

describe('base64', () => {
  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 255, 254, 13, 10])
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes))
  })
})

describe('encrypt/decrypt round-trip', () => {
  it('recovers the exact object it sealed', async () => {
    const salt = newSalt()
    const key = await deriveKey(PASSPHRASE, salt, FAST)
    const data = {
      profiles: [{ id: 'a', name: 'Personal', entries: [{ id: 'e', key: 'email', value: 'a@b.co' }] }],
      activeProfileId: 'a',
    }
    expect(await decryptJson(key, await encryptJson(key, data))).toEqual(data)
  })

  it('survives unicode, emoji, and newlines intact', async () => {
    const key = await deriveKey(PASSPHRASE, newSalt(), FAST)
    const data = { value: 'Calle Ñuñoa 3º · 日本語 · 🔐\nline two\ttab' }
    expect(await decryptJson(key, await encryptJson(key, data))).toEqual(data)
  })

  it('produces a different ciphertext each time for the same plaintext', async () => {
    // A repeated IV under the same key is a catastrophic AES-GCM failure, so
    // assert the nonce is actually fresh per encryption.
    const key = await deriveKey(PASSPHRASE, newSalt(), FAST)
    const a = await encryptJson(key, { value: 'same' })
    const b = await encryptJson(key, { value: 'same' })
    expect(a.iv).not.toEqual(b.iv)
    expect(a.ciphertext).not.toEqual(b.ciphertext)
  })
})

describe('key derivation', () => {
  it('gives the same key for the same passphrase and salt', async () => {
    const salt = newSalt()
    const first = await deriveKey(PASSPHRASE, salt, FAST)
    const second = await deriveKey(PASSPHRASE, salt, FAST)
    expect(await exportKey(first)).toEqual(await exportKey(second))
  })

  it('gives a different key for the same passphrase under a different salt', async () => {
    const first = await deriveKey(PASSPHRASE, newSalt(), FAST)
    const second = await deriveKey(PASSPHRASE, newSalt(), FAST)
    expect(await exportKey(first)).not.toEqual(await exportKey(second))
  })

  it('treats composed and decomposed accents as the same passphrase', async () => {
    // "café" typed on two keyboard layouts. Without NFKC these derive different
    // keys and the user is locked out of their own vault.
    const salt = newSalt()
    const composed = await deriveKey('café passphrase', salt, FAST)
    const decomposed = await deriveKey('café passphrase', salt, FAST)
    expect(await exportKey(composed)).toEqual(await exportKey(decomposed))
  })
})

describe('failure modes', () => {
  it('rejects the wrong passphrase', async () => {
    const salt = newSalt()
    const envelope = await encryptJson(await deriveKey(PASSPHRASE, salt, FAST), { value: 'secret' })
    const wrong = await deriveKey('not the passphrase', salt, FAST)
    await expect(decryptJson(wrong, envelope)).rejects.toThrow(WrongPassphraseError)
  })

  it('rejects tampered ciphertext rather than returning garbage', async () => {
    const key = await deriveKey(PASSPHRASE, newSalt(), FAST)
    const envelope = await encryptJson(key, { value: 'secret' })
    const bytes = fromBase64(envelope.ciphertext)
    bytes[0] = bytes[0]! ^ 0xff
    const tampered: Envelope = { iv: envelope.iv, ciphertext: toBase64(bytes) }
    await expect(decryptJson(key, tampered)).rejects.toThrow(WrongPassphraseError)
  })

  it('rejects a swapped IV', async () => {
    const key = await deriveKey(PASSPHRASE, newSalt(), FAST)
    const a = await encryptJson(key, { value: 'one' })
    const b = await encryptJson(key, { value: 'two' })
    await expect(decryptJson(key, { iv: b.iv, ciphertext: a.ciphertext })).rejects.toThrow(
      WrongPassphraseError,
    )
  })
})

describe('session key export/import', () => {
  it('decrypts with a key that made the session round-trip', async () => {
    // This is the path the popup takes on every open while unlocked: the key
    // is exported to chrome.storage.session and re-imported. If this breaks,
    // the vault appears corrupt to an unlocked user.
    const key = await deriveKey(PASSPHRASE, newSalt(), FAST)
    const envelope = await encryptJson(key, { value: 'secret' })
    const revived = await importKey(await exportKey(key))
    expect(await decryptJson(revived, envelope)).toEqual({ value: 'secret' })
  })
})
