import type { VaultFile } from './schema'
import type { Envelope } from './crypto'

/**
 * Serialize and validate the encrypted backup file.
 *
 * A backup is just the on-disk VaultFile — salt, KDF params, and the AES-GCM
 * envelope — wrapped in a small header. It is NOT decrypted here and carries no
 * plaintext: the ciphertext is exactly what already sits in chrome.storage.local,
 * so exporting it leaks nothing that a passphrase doesn't already gate.
 *
 * This is a data-loss / data-exposure critical path. Every change needs a
 * passing round-trip in transfer.test.ts, and parseBackup must stay strict —
 * importing overwrites the vault, so a malformed file has to be rejected before
 * it can clobber a good one, not after.
 */

export const BACKUP_FORMAT = 'formvault-backup'
export const BACKUP_VERSION = 1

export interface Backup {
  format: typeof BACKUP_FORMAT
  backupVersion: number
  /** ISO 8601, for the human reading the file. Never trusted on import. */
  exportedAt: string
  file: VaultFile
}

export class BadBackupError extends Error {
  constructor(message = "This isn't a FormVault backup file.") {
    super(message)
    this.name = 'BadBackupError'
  }
}

export function serializeBackup(file: VaultFile, exportedAtMs: number): string {
  const backup: Backup = {
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    exportedAt: new Date(exportedAtMs).toISOString(),
    file,
  }
  return JSON.stringify(backup, null, 2)
}

/**
 * Parse a backup back to the VaultFile it wraps, rejecting anything that isn't
 * unmistakably one of ours. Returns the VaultFile ready to write; the caller
 * still has to verify the passphrase opens it before committing.
 */
export function parseBackup(text: string): VaultFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BadBackupError("That file isn't valid JSON.")
  }

  if (!isObject(raw) || raw.format !== BACKUP_FORMAT) {
    throw new BadBackupError()
  }
  if (typeof raw.backupVersion !== 'number' || raw.backupVersion > BACKUP_VERSION) {
    throw new BadBackupError(
      'This backup was written by a newer version of FormVault. Update the extension to import it.',
    )
  }

  const file = raw.file
  if (!isVaultFile(file)) {
    throw new BadBackupError('This backup is missing or has a damaged vault.')
  }
  return file
}

function isVaultFile(value: unknown): value is VaultFile {
  if (!isObject(value)) return false
  if (typeof value.schemaVersion !== 'number') return false
  if (!isObject(value.kdf)) return false
  if (typeof value.kdf.salt !== 'string' || typeof value.kdf.iterations !== 'number') return false
  return isEnvelope(value.envelope)
}

function isEnvelope(value: unknown): value is Envelope {
  return isObject(value) && typeof value.iv === 'string' && typeof value.ciphertext === 'string'
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
