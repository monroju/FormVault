import { describe, expect, it } from 'vitest'
import {
  ACCEPTED_BACKUP_FORMATS,
  BadBackupError,
  BACKUP_FORMAT,
  parseBackup,
  serializeBackup,
} from './transfer'
import type { VaultFile } from './schema'

const FILE: VaultFile = {
  schemaVersion: 1,
  kdf: { salt: 'c2FsdA==', iterations: 600_000 },
  envelope: { iv: 'aXY=', ciphertext: 'Y2lwaGVy' },
}

describe('backup round-trip', () => {
  it('serializes and parses back the exact VaultFile', () => {
    const text = serializeBackup(FILE, Date.parse('2026-07-18T00:00:00Z'))
    expect(parseBackup(text)).toEqual(FILE)
  })

  it('records a human-readable header without disturbing the file', () => {
    const text = serializeBackup(FILE, Date.parse('2026-07-18T00:00:00Z'))
    const parsed = JSON.parse(text)
    expect(parsed.format).toBe(BACKUP_FORMAT)
    expect(parsed.backupVersion).toBe(1)
    expect(parsed.exportedAt).toBe('2026-07-18T00:00:00.000Z')
  })
})

describe('a rename must never orphan a backup', () => {
  /**
   * Exactly what the shipped v0.1.0 wrote, before the FormVault → Quillfill
   * rename. Hardcoded rather than generated: the point is that this literal
   * text, which real users have on disk, still restores.
   */
  const PRE_RENAME_BACKUP = JSON.stringify({
    format: 'formvault-backup',
    backupVersion: 1,
    exportedAt: '2026-07-20T09:14:00.000Z',
    file: FILE,
  })

  it('restores a backup exported before the rename', () => {
    expect(parseBackup(PRE_RENAME_BACKUP)).toEqual(FILE)
  })

  it('still writes only the current format', () => {
    expect(JSON.parse(serializeBackup(FILE, 0)).format).toBe('quillfill-backup')
  })

  it('keeps every format it has ever written readable', () => {
    // Removing an entry here strands whoever exported under that name. If this
    // list ever shrinks, that is the bug, not this test.
    expect(ACCEPTED_BACKUP_FORMATS).toContain('quillfill-backup')
    expect(ACCEPTED_BACKUP_FORMATS).toContain('formvault-backup')
  })

  it('still refuses a format marker that was never ours', () => {
    const foreign = PRE_RENAME_BACKUP.replace('formvault-backup', 'onefill-backup')
    expect(() => parseBackup(foreign)).toThrow(BadBackupError)
  })

  it('applies the version ceiling to an old-format backup too', () => {
    const tooNew = PRE_RENAME_BACKUP.replace('"backupVersion":1', '"backupVersion":99')
    expect(() => parseBackup(tooNew)).toThrow(/newer version/)
  })
})

describe('parseBackup rejects anything that could clobber a good vault', () => {
  it('rejects non-JSON', () => {
    expect(() => parseBackup('not json {')).toThrow(BadBackupError)
  })

  it('rejects JSON without our format marker', () => {
    expect(() => parseBackup(JSON.stringify({ file: FILE }))).toThrow(BadBackupError)
  })

  it('rejects a newer backup version', () => {
    const text = serializeBackup(FILE, 0).replace('"backupVersion": 1', '"backupVersion": 99')
    expect(() => parseBackup(text)).toThrow(/newer version/)
  })

  it('rejects a backup whose envelope is missing a field', () => {
    const broken = {
      format: BACKUP_FORMAT,
      backupVersion: 1,
      exportedAt: 'x',
      file: { schemaVersion: 1, kdf: { salt: 's', iterations: 1 }, envelope: { iv: 'x' } },
    }
    expect(() => parseBackup(JSON.stringify(broken))).toThrow(BadBackupError)
  })

  it('rejects a backup with a non-numeric iteration count', () => {
    const broken = {
      format: BACKUP_FORMAT,
      backupVersion: 1,
      exportedAt: 'x',
      file: { schemaVersion: 1, kdf: { salt: 's', iterations: '600000' }, envelope: FILE.envelope },
    }
    expect(() => parseBackup(JSON.stringify(broken))).toThrow(BadBackupError)
  })
})
