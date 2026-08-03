import { decryptJson, deriveKey, encryptJson, newSalt, DEFAULT_ITERATIONS } from './crypto'
import {
  emptyVault,
  migrate,
  SCHEMA_VERSION,
  type StoredVault,
  type VaultData,
  type VaultFile,
} from './schema'
import { parseBackup, serializeBackup } from './transfer'

const VAULT_FILE_KEY = 'vaultFile'

export async function isInitialized(): Promise<boolean> {
  return (await readVaultFile()) !== null
}

export async function readVaultFile(): Promise<VaultFile | null> {
  const stored = await chrome.storage.local.get(VAULT_FILE_KEY)
  return (stored[VAULT_FILE_KEY] as VaultFile | undefined) ?? null
}

/**
 * First run. Derives a key from the passphrase and seals an empty vault with it.
 * There is no recovery path by design — if the passphrase is lost, so is the
 * vault. The setup UI has to say so before this is called.
 */
export async function createVault(passphrase: string): Promise<{ key: CryptoKey; vault: VaultData }> {
  if (await isInitialized()) {
    throw new Error('A vault already exists on this device.')
  }
  const salt = newSalt()
  const key = await deriveKey(passphrase, salt, DEFAULT_ITERATIONS)
  const vault = emptyVault()
  await writeVault(key, { salt, iterations: DEFAULT_ITERATIONS }, vault)
  return { key, vault }
}

/** Throws WrongPassphraseError if the passphrase does not open the vault. */
export async function unlockVault(passphrase: string): Promise<{ key: CryptoKey; vault: VaultData }> {
  const file = await readVaultFile()
  if (!file) throw new Error('No vault on this device yet.')
  const key = await deriveKey(passphrase, file.kdf.salt, file.kdf.iterations)
  const data = await decryptJson<StoredVault>(key, file.envelope)
  return { key, vault: migrate(data, file.schemaVersion) }
}

/** Decrypt with a key already held in session, skipping the PBKDF2 cost. */
export async function loadVault(key: CryptoKey): Promise<VaultData> {
  const file = await readVaultFile()
  if (!file) throw new Error('No vault on this device yet.')
  const data = await decryptJson<StoredVault>(key, file.envelope)
  return migrate(data, file.schemaVersion)
}

export async function saveVault(key: CryptoKey, vault: VaultData): Promise<void> {
  const file = await readVaultFile()
  if (!file) throw new Error('No vault on this device yet.')
  await writeVault(key, file.kdf, vault)
}

async function writeVault(
  key: CryptoKey,
  kdf: VaultFile['kdf'],
  vault: VaultData,
): Promise<void> {
  const file: VaultFile = {
    schemaVersion: SCHEMA_VERSION,
    kdf,
    envelope: await encryptJson(key, vault),
  }
  await chrome.storage.local.set({ [VAULT_FILE_KEY]: file })
}

/** Destroys the vault irrecoverably. Only reachable from an explicit confirm. */
export async function destroyVault(): Promise<void> {
  await chrome.storage.local.remove(VAULT_FILE_KEY)
}

/**
 * Serialize the encrypted vault for backup. Reads the on-disk ciphertext as-is —
 * the key is never needed and no plaintext is produced, so this works whether or
 * not the vault is currently unlocked.
 */
export async function exportBackup(exportedAtMs: number): Promise<string> {
  const file = await readVaultFile()
  if (!file) throw new Error('No vault on this device yet.')
  return serializeBackup(file, exportedAtMs)
}

/**
 * Restore a backup, replacing whatever vault is on this device.
 *
 * The passphrase is verified against the backup's own KDF and envelope BEFORE
 * anything is written, so a wrong passphrase or a corrupt file throws
 * WrongPassphraseError and the existing vault is left untouched. Only a backup
 * that provably opens can overwrite the local one — importing can never leave
 * the device holding a vault nobody can open. Returns the opened vault and its
 * key so the caller can drop straight into the unlocked state.
 */
export async function importBackup(
  text: string,
  passphrase: string,
): Promise<{ key: CryptoKey; vault: VaultData }> {
  const file = parseBackup(text)
  const key = await deriveKey(passphrase, file.kdf.salt, file.kdf.iterations)
  const data = await decryptJson<StoredVault>(key, file.envelope) // WrongPassphraseError before any write
  const vault = migrate(data, file.schemaVersion)
  await chrome.storage.local.set({ [VAULT_FILE_KEY]: file })
  return { key, vault }
}
