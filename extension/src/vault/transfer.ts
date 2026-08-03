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

export const BACKUP_FORMAT = 'quillfill-backup'

/**
 * Every format string this tool has ever written, and every one it must still
 * be able to read. `BACKUP_FORMAT` is what a *new* export says; this is what an
 * *import* accepts.
 *
 * The 2026-07-21 rename changed the string, and a strict equality check against
 * the new one alone would have told everybody who exported under the old name
 * that their own backup "isn't a Quillfill backup file" — on the one path
 * documented above as data-loss critical, and the one thing standing between a
 * user and an unopenable vault. A rename is cosmetic; a file format is a
 * promise. Never remove an entry from this list, and add to it if the product
 * is ever renamed again.
 */
export const ACCEPTED_BACKUP_FORMATS: readonly string[] = [
  BACKUP_FORMAT,
  'formvault-backup', // pre-0.2.0, when Quillfill was called FormVault
]

export const BACKUP_VERSION = 1

export interface Backup {
  format: typeof BACKUP_FORMAT
  backupVersion: number
  /** ISO 8601, for the human reading the file. Never trusted on import. */
  exportedAt: string
  file: VaultFile
}

export class BadBackupError extends Error {
  constructor(message = "This isn't a Quillfill backup file.") {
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
 *
 * Reads every format this tool has ever written (see ACCEPTED_BACKUP_FORMATS).
 * That is a widening of what is accepted, not a loosening of the check: the
 * string must still match one of ours exactly, and everything downstream —
 * version ceiling, shape validation, and the caller's passphrase verification
 * before any write — is unchanged.
 */
export function parseBackup(text: string): VaultFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BadBackupError("That file isn't valid JSON.")
  }

  if (!isObject(raw) || typeof raw.format !== 'string' || !ACCEPTED_BACKUP_FORMATS.includes(raw.format)) {
    throw new BadBackupError()
  }
  if (typeof raw.backupVersion !== 'number' || raw.backupVersion > BACKUP_VERSION) {
    throw new BadBackupError(
      'This backup was written by a newer version of Quillfill. Update the extension to import it.',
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
