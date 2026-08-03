import { isFillable, type FieldMeta } from '../matcher/infer'
import { suggestFills, type Suggestion } from '../matcher/match'
import { describeProfile } from '../vault/describe'
import { activeProfile, type Profile, type VaultData } from '../vault/schema'
import type {
  FieldQuestion,
  OpenQuestion,
  ResolvedFill,
  ResolveReply,
  ResolveRequest,
  Resolver,
} from './types'

/**
 * Anything at or above this stands on its own. Below it the fill is offered but
 * flagged for review. Set high on purpose: a contextual guess that quietly
 * writes the wrong past address into an immigration form is a far worse failure
 * than one that asks.
 */
export const RESOLVER_AUTO_CONFIDENCE = 0.85

/** Below this a resolver's answer is discarded outright as noise. */
export const RESOLVER_MIN_CONFIDENCE = 0.4

export interface ContextualFills {
  /** Heuristic matches, minus any a resolver has re-pointed at a sibling. */
  matched: Suggestion[]
  /** Resolver answers, validated and rejoined locally. */
  resolved: ResolvedFill[]
  /** Fields nothing could answer — what the user actually gets asked. */
  open: OpenQuestion[]
}

/**
 * The whole contextual fill flow.
 *
 * Order matters and is not negotiable: the deterministic matcher runs first and
 * keeps every field it can answer. That is what keeps `matcher/accuracy.test.ts`
 * meaningful as a regression net — no resolver, however good, can regress a
 * field the heuristics already get right.
 *
 * Two kinds of field are then put to the resolver:
 *
 *  1. **Leftovers** the heuristics declined outright.
 *  2. **Contested** fields — ones the heuristics matched, but where the vault
 *     holds several values for that key and the matcher just took the default.
 *     "Previous employer" matches the `organization` pattern with total
 *     confidence and then fills the *current* employer, because patterns cannot
 *     read tense. This is the failure schema 2 exists to fix, so a field with
 *     `alternatives` is by definition a question worth asking.
 *
 * On a contested field the resolver may only re-point the match **within the
 * group the heuristics chose** — at one of the user's own siblings. It can
 * never overrule *which kind of thing* the field wants. That bound is what lets
 * this run in front of a 100%-accurate corpus without endangering it.
 *
 * With no resolver, this degrades to exactly today's behaviour plus a list of
 * what went unanswered.
 */
export async function resolveFills(
  fields: FieldMeta[],
  vault: VaultData,
  resolver?: Resolver,
  signal?: AbortSignal,
): Promise<ContextualFills> {
  const profile = activeProfile(vault)
  const matched = suggestFills(fields, profile.entries)

  const answered = new Set(matched.map((s) => s.field.id))
  const leftovers = fields.filter((f) => !answered.has(f.id) && isFillable(f))
  const contested = matched.filter((s) => s.alternatives && s.alternatives.length > 0)

  const asking = [...leftovers, ...contested.map((s) => s.field)]
  if (!resolver || asking.length === 0) {
    return { matched, resolved: [], open: leftovers.map((field) => ({ field })) }
  }

  const request = buildRequest(asking, profile)
  let reply: ResolveReply
  try {
    reply = await resolver.resolve(request, signal)
  } catch {
    // A resolver that errors, times out, or is offline must degrade to the
    // heuristic result, never to a broken popup.
    return { matched, resolved: [], open: leftovers.map((field) => ({ field })) }
  }

  return applyReply(request, reply, { matched, leftovers, contested, profile, source: resolver.name })
}

/**
 * Build the outbound payload. This is the only place a request is constructed,
 * so it is the only place that has to be right about what may leave the device.
 *
 * `isFillable` is re-checked here as defence in depth: the scanner already drops
 * password fields upstream, but a password field's *label* must never be sent
 * anywhere either, and this function must not depend on a caller having
 * filtered correctly.
 */
export function buildRequest(fields: FieldMeta[], profile: Profile): ResolveRequest {
  return {
    questions: fields.filter(isFillable).map(toQuestion),
    facts: describeProfile(profile),
  }
}

/**
 * Copy across only the four descriptive properties, field by field. Written as
 * an explicit construction rather than a spread-and-delete so that a property
 * added to FieldMeta later — one holding page content, or a captured value —
 * cannot silently start being transmitted.
 */
function toQuestion(field: FieldMeta): FieldQuestion {
  const question: FieldQuestion = { id: field.id }
  if (field.label) question.label = field.label
  if (field.name) question.name = field.name
  if (field.placeholder) question.placeholder = field.placeholder
  if (field.inputType) question.inputType = field.inputType
  return question
}

interface ApplyContext {
  matched: Suggestion[]
  leftovers: FieldMeta[]
  contested: Suggestion[]
  profile: Profile
  source: string
}

/**
 * Validate a reply and rejoin it to local objects.
 *
 * Every answer is checked against what was actually asked and what the profile
 * actually holds; nothing is trusted. An answer is dropped when it points at a
 * question we never asked, at a fact that does not exist, at a sibling group it
 * was not invited to re-point, or when it is too weak to be worth showing. A
 * resolver returning a *value* instead of an id simply fails to resolve and its
 * answer is discarded, which is the intended outcome.
 */
function applyReply(
  request: ResolveRequest,
  reply: ResolveReply,
  { matched, leftovers, contested, profile, source }: ApplyContext,
): ContextualFills {
  const open = new Map(leftovers.map((f) => [f.id, f]))
  const contestedBy = new Map(contested.map((s) => [s.field.id, s]))
  const facts = new Map(profile.entries.map((e) => [e.id, e]))
  const askedIds = new Set(request.questions.map((q) => q.id))

  const resolved: ResolvedFill[] = []
  const declined = new Map<string, string>()
  const superseded = new Set<string>()
  const seen = new Set<string>()

  for (const answer of Array.isArray(reply?.answers) ? reply.answers : []) {
    const fieldId = answer?.fieldId
    const field = open.get(fieldId) ?? contestedBy.get(fieldId)?.field
    // Unknown id, a question we never asked, or a second answer for a field we
    // already took one for. First answer wins; a resolver does not get to
    // overwrite itself.
    if (!field || !askedIds.has(fieldId) || seen.has(fieldId)) continue
    seen.add(fieldId)

    const reason = typeof answer.reason === 'string' ? answer.reason : ''
    const entry = answer.factId ? facts.get(answer.factId) : undefined
    const confidence = clamp(answer.confidence)

    // An id we don't have is either a mistake or an invented value; both are
    // treated as a decline and neither is ever filled.
    if (!entry || confidence < RESOLVER_MIN_CONFIDENCE) {
      declined.set(fieldId, reason)
      continue
    }

    const held = contestedBy.get(fieldId)
    if (held) {
      // A contested field: only a sibling of the heuristic pick is allowed, and
      // agreeing with it changes nothing worth reporting.
      const siblings = held.alternatives ?? []
      if (!siblings.some((e) => e.id === entry.id)) continue
      superseded.add(fieldId)
    }

    resolved.push({
      field,
      entry,
      confidence,
      reason,
      source,
      needsReview: confidence < RESOLVER_AUTO_CONFIDENCE,
    })
  }

  const stillOpen: OpenQuestion[] = leftovers
    .filter((f) => !resolved.some((r) => r.field.id === f.id))
    .map((field) => {
      const reason = declined.get(field.id)
      return reason ? { field, reason } : { field }
    })

  return {
    matched: matched.filter((s) => !superseded.has(s.field.id)),
    resolved: resolved.sort((a, b) => b.confidence - a.confidence),
    open: stillOpen,
  }
}

function clamp(confidence: unknown): number {
  return typeof confidence === 'number' && Number.isFinite(confidence)
    ? Math.min(1, Math.max(0, confidence))
    : 0
}
