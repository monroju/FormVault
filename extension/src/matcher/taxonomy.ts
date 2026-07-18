/**
 * The fixed part of the field taxonomy.
 *
 * Deliberately small and country-neutral. If you are tempted to add
 * "NIE Number" or "SSN" or "Aadhaar" here, don't — that is what the 'custom'
 * key is for. Anything that belongs to one country's bureaucracy is the user's
 * to define, not ours to ship. See CLAUDE.md, Core Features #2.
 */

export type Category = 'identity' | 'address' | 'contact' | 'custom'

export const CATEGORY_LABELS: Record<Category, string> = {
  identity: 'Identity',
  address: 'Address',
  contact: 'Contact',
  custom: 'Custom fields',
}

export type FieldKey =
  | 'givenName'
  | 'familyName'
  | 'fullName'
  | 'dateOfBirth'
  | 'organization'
  | 'jobTitle'
  | 'addressLine1'
  | 'addressLine2'
  | 'city'
  | 'region'
  | 'postalCode'
  | 'country'
  | 'email'
  | 'phone'
  | 'custom'

export interface FieldDef {
  key: FieldKey
  label: string
  category: Category
  /** HTML autocomplete tokens. An exact hit here is as good as certainty. */
  autocomplete: string[]
  /** Matched against name/id/label/placeholder, in that order of trust. */
  patterns: RegExp[]
}

export const FIELD_DEFS: FieldDef[] = [
  {
    key: 'givenName',
    label: 'First name',
    category: 'identity',
    autocomplete: ['given-name'],
    patterns: [/\b(first|given|fore)[\s_-]*name\b/i, /^(fname|firstname|givenname)$/i, /\bnombre\b/i, /\bprénom\b/i, /\bvorname\b/i],
  },
  {
    key: 'familyName',
    label: 'Last name',
    category: 'identity',
    autocomplete: ['family-name'],
    patterns: [/\b(last|family|sur)[\s_-]*name\b/i, /^(lname|lastname|surname)$/i, /\bapellidos?\b/i, /\bnachname\b/i, /\bnom\b/i],
  },
  {
    key: 'fullName',
    label: 'Full name',
    category: 'identity',
    autocomplete: ['name'],
    patterns: [/\b(full|complete|legal)[\s_-]*name\b/i, /^(name|fullname|yourname)$/i, /\bnombre completo\b/i],
  },
  {
    key: 'dateOfBirth',
    label: 'Date of birth',
    category: 'identity',
    autocomplete: ['bday'],
    patterns: [/\b(date[\s_-]*of[\s_-]*birth|birth[\s_-]*date|birthday)\b/i, /^(dob|bday)$/i, /\bfecha de nacimiento\b/i, /\bgeburtsdatum\b/i],
  },
  {
    key: 'organization',
    label: 'Company / organization',
    category: 'identity',
    autocomplete: ['organization'],
    patterns: [/\b(company|organi[sz]ation|employer|business)[\s_-]*(name)?\b/i, /^(org|company)$/i],
  },
  {
    key: 'jobTitle',
    label: 'Job title',
    category: 'identity',
    autocomplete: ['organization-title'],
    patterns: [/\b(job|position)[\s_-]*title\b/i, /^(title|jobtitle|occupation|role)$/i],
  },
  {
    key: 'addressLine1',
    label: 'Address line 1',
    category: 'address',
    autocomplete: ['address-line1', 'street-address'],
    patterns: [
      /\b(street|address)[\s_-]*(line)?[\s_-]*1\b/i,
      // "street address" with no number. The lookahead keeps this off
      // "street address 2", which addressLine2 has an equal-weight claim on and
      // would lose purely on definition order.
      /\bstreet[\s_-]*address\b(?![\s_-]*(line[\s_-]*)?2)/i,
      // "Home/Mailing/Residential/… Address" — a qualifier before "address" is a
      // strong line-1 signal. The qualifier list deliberately excludes "email",
      // so "Email Address" never lands here; the lookahead keeps it off line 2.
      /\b(home|mailing|residential|postal|physical|current|permanent|billing|shipping|delivery)[\s_-]+address\b(?![\s_-]*(line[\s_-]*)?2)/i,
      /^(address|street|addr|address1|streetaddress)$/i,
      /\bdirección\b/i,
      /\bstra(ss|ß)e\b/i,
    ],
  },
  {
    key: 'addressLine2',
    label: 'Address line 2',
    category: 'address',
    autocomplete: ['address-line2'],
    patterns: [/\b(address|street)[\s_-]*(line)?[\s_-]*2\b/i, /^(address2|addr2|apt|unit|suite)$/i, /\b(apartment|suite|unit)\b/i],
  },
  {
    key: 'city',
    label: 'City',
    category: 'address',
    autocomplete: ['address-level2'],
    patterns: [/\b(city|town|locality)\b/i, /^(city|town)$/i, /\bciudad\b/i, /\bstadt\b/i, /\bville\b/i],
  },
  {
    key: 'region',
    label: 'State / province / region',
    category: 'address',
    autocomplete: ['address-level1'],
    patterns: [/\b(state|province|region|county)\b/i, /^(state|province|region)$/i, /\bprovincia\b/i],
  },
  {
    key: 'postalCode',
    label: 'Postal code',
    category: 'address',
    autocomplete: ['postal-code'],
    patterns: [/\b(post(al)?[\s_-]*code|zip[\s_-]*code)\b/i, /^(zip|postcode|postalcode|cp|plz)$/i, /\bcódigo postal\b/i],
  },
  {
    key: 'country',
    label: 'Country',
    category: 'address',
    autocomplete: ['country', 'country-name'],
    patterns: [/\bcountry\b/i, /^(country|nation)$/i, /\bpaís\b/i, /\bpais\b/i, /\bpays\b/i, /\bland\b/i],
  },
  {
    key: 'email',
    label: 'Email',
    category: 'contact',
    autocomplete: ['email'],
    patterns: [/\be[\s_-]*mail\b/i, /^(email|mail|emailaddress)$/i, /\bcorreo\b/i, /\bcourriel\b/i],
  },
  {
    key: 'phone',
    label: 'Phone',
    category: 'contact',
    autocomplete: ['tel', 'tel-national'],
    patterns: [/\b(phone|telephone|mobile|cell)[\s_-]*(number|no)?\b/i, /^(tel|phone|mobile|telefono|telefon)$/i, /\bteléfono\b/i],
  },
]

export function fieldDef(key: FieldKey): FieldDef | undefined {
  return FIELD_DEFS.find((d) => d.key === key)
}

export function labelFor(key: FieldKey, fallback: string): string {
  return fieldDef(key)?.label ?? fallback
}
