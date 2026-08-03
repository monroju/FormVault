import type { FactDescriptor } from '../vault/describe'
import { RESOLVER_MIN_CONFIDENCE } from './resolve'
import type { FieldQuestion, ResolveAnswer, ResolveReply, ResolveRequest, Resolver } from './types'

/**
 * A resolver that runs entirely on-device, with no network and no model.
 *
 * It exists for three reasons, in order of importance:
 *
 *  1. It makes the contextual flow shippable *now*, and free forever. The
 *     extension's whole trust story is "0 network requests"; a resolver that
 *     keeps that true is worth having even though it is weaker than a model.
 *  2. It is the fallback when a hosted resolver is unavailable, declined, or
 *     unpaid for.
 *  3. It is the reference implementation of the `Resolver` contract, so a
 *     remote one can be swapped in behind the same validation.
 *
 * The strategy is word overlap between the question and what the vault says it
 * holds, plus two things a regex matcher structurally cannot do: it weighs the
 * user's own `context` notes, and it reads temporal qualifiers ("previous
 * address", "current employer") to choose *between* facts that compete for the
 * same field. That second part is the entire point of schema 2.
 *
 * It is a heuristic, so it caps its own confidence below
 * `RESOLVER_AUTO_CONFIDENCE` and every answer it gives arrives flagged for
 * review. It suggests; it never decides.
 */
export const LOCAL_MAX_CONFIDENCE = 0.8

/**
 * Enough shared meaning to be worth showing the user at all. Tied to the
 * caller's floor rather than picked independently: a resolver that emits
 * answers `resolveFills` will throw away is just a slower way of declining, and
 * the dead band between two hand-tuned numbers is where that hides.
 */
const LOCAL_MIN_SCORE = RESOLVER_MIN_CONFIDENCE

export function createLocalResolver(): Resolver {
  return {
    name: 'On-device',
    async resolve(request: ResolveRequest): Promise<ResolveReply> {
      return { answers: request.questions.map((q) => answer(q, request.facts)) }
    },
  }
}

function answer(question: FieldQuestion, facts: FactDescriptor[]): ResolveAnswer {
  const asked = tokenize([question.label, question.name, question.placeholder])
  if (asked.size === 0) {
    return { fieldId: question.id, factId: null, confidence: 0, reason: 'nothing to read in this field' }
  }

  const wants = temporalSenseOf(asked)
  let best: { fact: FactDescriptor; score: number } | null = null

  for (const fact of facts) {
    if (fact.shape === 'empty') continue // nothing saved behind it
    if (!shapeFits(question, fact)) continue

    let score = overlap(asked, tokenize([fact.label, fact.context, fact.record?.label]))
    if (score === 0) continue

    // The part a pattern matcher can't do: "previous address" should reach past
    // the default to the address the user annotated as an old one, and "current"
    // should stay on the default.
    if (wants === 'past') score += fact.primary ? -0.2 : 0.25
    else if (wants === 'present') score += fact.primary ? 0.15 : -0.2
    else if (fact.primary) score += 0.05 // no qualifier: mild nudge to the default

    if (!best || score > best.score) best = { fact, score }
  }

  if (!best || best.score < LOCAL_MIN_SCORE) {
    return {
      fieldId: question.id,
      factId: null,
      confidence: 0,
      reason: 'nothing saved looks like an answer to this',
    }
  }

  return {
    fieldId: question.id,
    factId: best.fact.id,
    confidence: Math.min(LOCAL_MAX_CONFIDENCE, best.score),
    reason: reasonFor(best.fact),
  }
}

function reasonFor(fact: FactDescriptor): string {
  if (fact.context) return `your "${fact.label}" (${fact.context})`
  if (fact.record) return `your "${fact.label}" from ${fact.record.label}`
  return `your "${fact.label}"`
}

/**
 * Does the form want a past value or the current one? Read off the question's
 * own words, which is where forms actually say it.
 */
const PAST_WORDS = new Set(['previous', 'prior', 'former', 'past', 'old', 'earlier', 'anterior', 'antigua', 'vorherige'])
const PRESENT_WORDS = new Set(['current', 'present', 'now', 'today', 'actual', 'aktuelle'])

function temporalSenseOf(tokens: Set<string>): 'past' | 'present' | 'neither' {
  const past = [...tokens].some((t) => PAST_WORDS.has(t))
  const present = [...tokens].some((t) => PRESENT_WORDS.has(t))
  // A question saying both ("your current and previous addresses") is telling
  // us nothing useful about which box this is, so claim nothing.
  if (past === present) return 'neither'
  return past ? 'past' : 'present'
}

/**
 * Reject a mapping the input type already rules out. An `<input type="email">`
 * cannot want a date, and the vault's `shape` says so without disclosing the
 * value — this is the whole reason `shape` is in the descriptor.
 */
const TYPE_SHAPES: Record<string, string[]> = {
  email: ['email'],
  tel: ['phone', 'number'],
  date: ['date'],
  number: ['number'],
  url: ['text'],
}

function shapeFits(question: FieldQuestion, fact: FactDescriptor): boolean {
  const allowed = question.inputType ? TYPE_SHAPES[question.inputType] : undefined
  return !allowed || allowed.includes(fact.shape)
}

/**
 * Overlap weighted toward the *question* being covered rather than the fact.
 * Forms ask long questions ("the full postal address at which you were living")
 * about short facts ("Address line 1"), so scoring on the shorter side and
 * ignoring the padding is what makes verbose government forms match at all.
 */
function overlap(asked: Set<string>, held: Set<string>): number {
  if (held.size === 0) return 0
  let shared = 0
  for (const token of held) if (asked.has(token)) shared++
  if (shared === 0) return 0
  return shared / Math.min(asked.size, held.size)
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'for', 'from', 'has', 'have', 'if', 'in',
  'is', 'it', 'me', 'my', 'no', 'not', 'of', 'on', 'or', 'our', 'please', 'so', 'the', 'their',
  'this', 'to', 'up', 'us', 'was', 'we', 'were', 'what', 'which', 'will', 'with', 'you', 'your',
  'de', 'del', 'la', 'el', 'los', 'las', 'su', 'sus', 'y', 'en', 'que', 'der', 'die', 'das', 'und',
  'ihre', 'le', 'les', 'et', 'votre', 'vos',
])

/**
 * Words, lowercased and diacritic-folded, minus filler. Splits camelCase and
 * snake_case so `previousAddressLine1` and `previous_address_1` read the same as
 * "Previous address line 1" — field names are written in all three styles.
 */
export function tokenize(parts: (string | undefined)[]): Set<string> {
  const tokens = new Set<string>()
  for (const part of parts) {
    if (!part) continue
    const words = part
      .normalize('NFD')
      .replace(new RegExp('[\u0300-\u036f]', 'g'), '') // same folding as matcher/infer.ts
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      // Letter/digit boundary too, so camelCase `addressLine1` splits the same
      // way `address_line_1` does. Without it the two spellings tokenize
      // differently and only one of them ever matches.
      .replace(/([a-zA-Z])([0-9])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
    for (const word of words) {
      // Single letters are noise, but a lone digit is the whole difference
      // between "address line 1" and "address line 2".
      if (STOPWORDS.has(word) || (word.length < 2 && !/^[0-9]$/.test(word))) continue
      tokens.add(word)
    }
  }
  return tokens
}
