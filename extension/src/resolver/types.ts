import type { FactDescriptor } from '../vault/describe'
import type { Entry } from '../vault/schema'
import type { FieldMeta } from '../matcher/infer'

/**
 * The contract for a contextual matching layer — the thing that answers "this
 * form is asking about a previous address; which of the three you have saved is
 * that?" when the heuristic matcher has already given up.
 *
 * The interface is deliberately narrow and value-free in both directions:
 *
 *  - **Out** goes a `ResolveRequest`: the form's *questions*, and a value-free
 *    description of what the vault holds (see vault/describe.ts). Never a saved
 *    value, and never a value the user has already typed into the page.
 *  - **Back** comes a `ResolveReply`: references, by id, to facts the vault
 *    already has. Never a value.
 *
 * That asymmetry is the whole security model. A resolver — local, remote, model
 * driven, whatever it ends up being — can at worst point at the wrong fact the
 * user already saved. It can never introduce content into a form, so it is not
 * an injection path, and it never learns the answers it is helping to place.
 *
 * `resolveFills` enforces both halves at runtime rather than trusting them, so
 * a buggy or hostile implementation of this interface fails closed.
 */
export interface Resolver {
  /** Shown in the UI so the user knows what answered. */
  readonly name: string
  resolve(request: ResolveRequest, signal?: AbortSignal): Promise<ResolveReply>
}

/**
 * A form field as a *question*, with everything identifying stripped.
 *
 * Note what is absent: `currentValue`. What the user has already typed into the
 * page is as sensitive as anything in the vault and there is no version of this
 * feature that needs it, so it never gets built into a request.
 */
export interface FieldQuestion {
  /** The FieldMeta id, opaque; the only thing a reply may point at. */
  id: string
  label?: string
  name?: string
  placeholder?: string
  inputType?: string
}

export interface ResolveRequest {
  /** Only the fields the deterministic matcher could not answer. */
  questions: FieldQuestion[]
  /** What the vault holds, without what it holds. */
  facts: FactDescriptor[]
}

export interface ResolveAnswer {
  /** Must be the id of a question that was actually asked. */
  fieldId: string
  /**
   * The fact to fill, by id. `null` is a legitimate, useful answer: it means
   * the vault has nothing for this question and the user should be asked. A
   * resolver that guesses rather than declining is worse than no resolver.
   */
  factId: string | null
  /** 0..1. Clamped on the way in; anything unparseable is treated as 0. */
  confidence: number
  /** Shown to the user next to the value, so they can sanity-check the logic. */
  reason: string
}

export interface ResolveReply {
  answers: ResolveAnswer[]
}

/**
 * A resolver's answer, validated and rejoined to the local field and entry.
 * Kept distinct from `Suggestion` so the UI can never render one as the other:
 * a heuristic match and a contextual guess deserve different treatment, and
 * `needsReview` says which.
 */
export interface ResolvedFill {
  field: FieldMeta
  entry: Entry
  confidence: number
  reason: string
  /** Which resolver answered, for display and for debugging a bad fill. */
  source: string
  /**
   * True unless the resolver was confident enough to stand on its own. The fill
   * UI must not auto-apply a reviewable fill; it highlights it and waits.
   */
  needsReview: boolean
}

/** A question nothing could answer. The user gets asked, and the reply is saved. */
export interface OpenQuestion {
  field: FieldMeta
  /** The resolver's explanation, when it declined rather than stayed silent. */
  reason?: string
}
