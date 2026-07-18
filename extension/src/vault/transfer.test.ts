import { describe, expect, it } from 'vitest'
import { BadBackupError, BACKUP_FORMAT, parseBackup, serializeBackup } from './transfer'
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
