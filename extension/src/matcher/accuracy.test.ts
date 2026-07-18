import { describe, expect, it } from 'vitest'
import { infer, type FieldMeta } from './infer'
import { MIN_CONFIDENCE } from './match'
import type { FieldKey } from './taxonomy'

/**
 * Field-matching accuracy corpus (Phase 4). Each case is one field named the way
 * some real form in the wild names it, across categories (shipping, government,
 * medical, HR, school) and languages. `expect` is the key it should infer, or
 * null when it should decline — a false match (filling the wrong box) is worse
 * than no match, so the negatives are as load-bearing as the positives.
 *
 * This is the regression net for the matcher: adding a pattern to widen recall
 * must not turn any negative here into a match.
 */

type Case = { note: string; field: Partial<FieldMeta>; expect: FieldKey | null }

const CORPUS: Case[] = [
  // --- Shipping / e-commerce (autocomplete-rich) ---
  { note: 'shipping given-name', field: { label: 'First name', autocomplete: 'shipping given-name' }, expect: 'givenName' },
  { note: 'family-name', field: { label: 'Last name', autocomplete: 'family-name' }, expect: 'familyName' },
  { note: 'full name', field: { label: 'Full name', autocomplete: 'name' }, expect: 'fullName' },
  { note: 'address-line1', field: { label: 'Address', autocomplete: 'address-line1' }, expect: 'addressLine1' },
  { note: 'apartment line2', field: { label: 'Apartment, suite, etc. (optional)', autocomplete: 'address-line2' }, expect: 'addressLine2' },
  { note: 'town/city', field: { label: 'Town / City' }, expect: 'city' },
  { note: 'zip code', field: { label: 'ZIP code', autocomplete: 'postal-code' }, expect: 'postalCode' },
  { note: 'country/region', field: { label: 'Country / Region', autocomplete: 'country' }, expect: 'country' },
  { note: 'tel', field: { label: 'Phone', autocomplete: 'tel' }, expect: 'phone' },
  { note: 'email input', field: { label: 'Email address', inputType: 'email' }, expect: 'email' },

  // --- Government forms ---
  { note: 'cryptic acrofield, no signal', field: { name: 'topmostSubform[0].Page1[0].f1_01[0]' }, expect: null },
  { note: 'cryptic acrofield + tooltip', field: { name: 'f1_02[0]', label: 'Legal first name' }, expect: 'givenName' },
  { note: 'given name(s) plural', field: { label: 'Given name(s)' }, expect: 'givenName' },
  { note: 'family name / surname', field: { label: 'Family name / Surname' }, expect: 'familyName' },
  { note: 'DOB with format hint', field: { label: 'Date of Birth (mm/dd/yyyy)' }, expect: 'dateOfBirth' },
  { note: 'mailing address', field: { label: 'Mailing Address' }, expect: 'addressLine1' },
  { note: 'city or town', field: { label: 'City or Town' }, expect: 'city' },
  { note: 'state or territory', field: { label: 'State or Territory' }, expect: 'region' },
  { note: 'zip or postal', field: { label: 'ZIP or Postal Code' }, expect: 'postalCode' },

  // --- Medical intake ---
  { note: 'patient first name', field: { name: 'patient_first_name', label: 'Patient First Name' }, expect: 'givenName' },
  { note: 'patient last name', field: { name: 'patient_last_name', label: 'Patient Last Name' }, expect: 'familyName' },
  { note: 'DOB abbrev', field: { label: 'DOB' }, expect: 'dateOfBirth' },
  { note: 'primary phone', field: { label: 'Primary Phone' }, expect: 'phone' },
  { note: 'home address', field: { label: 'Home Address' }, expect: 'addressLine1' },
  { note: 'state/province', field: { label: 'State / Province' }, expect: 'region' },

  // --- HR / employment ---
  { note: 'legal first name', field: { label: 'Legal First Name' }, expect: 'givenName' },
  { note: 'legal last name', field: { label: 'Legal Last Name' }, expect: 'familyName' },
  { note: 'mobile number', field: { label: 'Mobile Number' }, expect: 'phone' },
  { note: 'work email', field: { label: 'Work Email' }, expect: 'email' },
  { note: 'street address', field: { label: 'Street Address' }, expect: 'addressLine1' },
  { note: 'employer', field: { label: 'Employer' }, expect: 'organization' },
  { note: 'job title / position', field: { label: 'Job Title / Position' }, expect: 'jobTitle' },

  // --- School / education ---
  { note: 'student first name', field: { label: 'Student First Name' }, expect: 'givenName' },
  { note: 'parent/guardian email', field: { label: 'Parent / Guardian Email' }, expect: 'email' },
  { note: 'contact phone number', field: { label: 'Contact Phone Number' }, expect: 'phone' },
  { note: 'postal code', field: { label: 'Postal Code' }, expect: 'postalCode' },

  // --- International: Spanish / German / French ---
  { note: 'es nombre', field: { label: 'Nombre' }, expect: 'givenName' },
  { note: 'es apellidos', field: { label: 'Apellidos' }, expect: 'familyName' },
  { note: 'es correo', field: { label: 'Correo electrónico' }, expect: 'email' },
  { note: 'es telefono accent', field: { label: 'Teléfono' }, expect: 'phone' },
  { note: 'es direccion', field: { label: 'Dirección' }, expect: 'addressLine1' },
  { note: 'es ciudad', field: { label: 'Ciudad' }, expect: 'city' },
  { note: 'es provincia accent', field: { label: 'Región' }, expect: 'region' },
  { note: 'es codigo postal', field: { label: 'Código postal' }, expect: 'postalCode' },
  { note: 'es pais', field: { label: 'País' }, expect: 'country' },
  { note: 'de vorname', field: { label: 'Vorname' }, expect: 'givenName' },
  { note: 'de nachname', field: { label: 'Nachname' }, expect: 'familyName' },
  { note: 'de strasse eszett', field: { label: 'Straße' }, expect: 'addressLine1' },
  { note: 'de plz', field: { label: 'PLZ' }, expect: 'postalCode' },
  { note: 'fr prenom', field: { label: 'Prénom' }, expect: 'givenName' },
  { note: 'fr nom', field: { label: 'Nom' }, expect: 'familyName' },
  { note: 'fr courriel', field: { label: 'Courriel' }, expect: 'email' },
  { note: 'fr telephone', field: { label: 'Téléphone' }, expect: 'phone' },
  { note: 'fr ville', field: { label: 'Ville' }, expect: 'city' },
  { note: 'fr pays', field: { label: 'Pays' }, expect: 'country' },

  // --- Negatives: must decline, not misfire ---
  { note: 'search box', field: { label: 'Search', name: 'q' }, expect: null },
  { note: 'username', field: { label: 'Username', name: 'username' }, expect: null },
  { note: 'password skipped', field: { label: 'Email', inputType: 'password' }, expect: null },
  { note: 'coupon code not postal', field: { label: 'Coupon code', name: 'coupon' }, expect: null },
  { note: 'dependents not DOB/custom', field: { label: 'Number of dependents', name: 'dependents' }, expect: null },
  { note: 'preferred/nickname not legal name', field: { label: 'Preferred Name', name: 'nickname' }, expect: null },
  { note: 'comments', field: { label: 'Comments', name: 'comments' }, expect: null },
]

describe('matcher accuracy corpus', () => {
  for (const c of CORPUS) {
    it(`${c.expect ?? 'no match'} ← ${c.note}`, () => {
      const meta: FieldMeta = { id: '0', ...c.field }
      const result = infer(meta)
      if (c.expect === null) {
        // Either no guess, or one too weak to surface.
        expect(result === null || result.confidence < MIN_CONFIDENCE).toBe(true)
      } else {
        expect(result?.key).toBe(c.expect)
        expect(result!.confidence).toBeGreaterThanOrEqual(MIN_CONFIDENCE)
      }
    })
  }

  it('reports overall accuracy', () => {
    let hit = 0
    for (const c of CORPUS) {
      const r = infer({ id: '0', ...c.field })
      const got = r && r.confidence >= MIN_CONFIDENCE ? r.key : null
      if (got === c.expect) hit++
    }
    // eslint-disable-next-line no-console
    console.log(`matcher accuracy: ${hit}/${CORPUS.length} (${Math.round((100 * hit) / CORPUS.length)}%)`)
    expect(hit).toBe(CORPUS.length)
  })
})
