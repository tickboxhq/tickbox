import { resolveCategories } from './resolve.js'
import { parseConsentFromHeader, readConsent, writeConsent } from './storage.js'
import type {
  ConsentConfig,
  Jurisdiction,
  ResolvedCategory,
  StorageOptions,
  StoredConsent,
} from './types.js'

export type ConsentState = {
  /** True after the store has hydrated from the cookie (client-only). */
  ready: boolean
  /** True when the consent banner / preference centre should be visible. */
  isOpen: boolean
  /**
   * True when a notice card should be visible — set when the site has any
   * `notice`-mode category and no `consent`-mode category (the consent banner
   * already covers notice-mode categories in its list, so we don't show both).
   * Closes when the user saves, resets, or explicitly dismisses.
   */
  noticeOpen: boolean
  /** Map of category ID → granted (true) / denied (false). */
  decisions: Record<string, boolean>
  /** Resolved categories for the active jurisdiction. */
  resolved: ResolvedCategory[]
  /** Timestamp of the most-recent stored decision, if any. */
  storedAt: number | null
  /**
   * Identifies the visitor's most recent committed answer — pressing Accept,
   * Reject, or Save. `null` until they commit one.
   *
   * This is what tells a committed decision apart from every other state
   * change, and `applyConsent` keys the `tickbox:consent-changed` event on
   * it. Nothing else can: opening the banner and hydrating from the cookie
   * both leave `decisions` and `storedAt` looking exactly like a fresh
   * answer. Most sharply, under an opt-in jurisdiction every optional
   * category already defaults to false, so "Reject all" from a first-time
   * visitor produces a `decisions` object byte-identical to the one they
   * were shown — indistinguishable from a decision never made, which is how
   * first-visit rejections went unrecorded.
   *
   * An opaque, process-unique string rather than a per-store counter: a
   * counter restarts at zero for every new store, so a provider that
   * remounts (React StrictMode double-mounts in development, and any SPA
   * route change can do it) would hand `applyConsent` a count it had already
   * seen and either lose a real commit or invent one. Ids from this
   * sequence are never reused, so a remounted store cannot collide with its
   * predecessor, and `null` on a fresh store means a hydrated cookie — a
   * past commit, already in the audit log — can never re-dispatch.
   *
   * Deliberately stays `null` through `reset()`: it reopens the banner, and
   * the answer that follows is the thing worth recording. `dismissNotice()`
   * leaves it untouched for the same reason its own doc comment gives —
   * closing the notice is explicitly not a decision.
   */
  commitId: string | null
}

/**
 * Process-unique commit ids. Module-scoped rather than per-store so two
 * stores — or a remounted one — can never mint the same id; see
 * `ConsentState.commitId`.
 */
let commitSeq = 0
function nextCommitId(): string {
  commitSeq += 1
  return `c${commitSeq}`
}

type Listener = (state: ConsentState) => void

export type StoreOptions = {
  /** Storage options forwarded to the cookie reader/writer. */
  storage?: StorageOptions
  /** When `true`, side-effects like script rewriting fire on state changes. Defaults to true. */
  applyEffects?: boolean
  /** Custom side-effect handler. Receives `(state, resolved)` whenever decisions change. */
  onApply?: (state: ConsentState) => void
  /** Active jurisdiction. Required — pass `config.jurisdiction` after resolving 'auto'. */
  jurisdiction: Jurisdiction
}

/**
 * Framework-agnostic consent state machine.
 *
 * The store hydrates from the cookie on first read, keeps decisions in memory,
 * and broadcasts changes to subscribers. Adapters (`@tickboxhq/react`,
 * `@tickboxhq/vue`) bind to it via their idiomatic reactivity primitive.
 */
export class ConsentStore {
  private state: ConsentState
  private readonly listeners = new Set<Listener>()
  private readonly config: ConsentConfig
  private readonly options: StoreOptions

  constructor(config: ConsentConfig, options: StoreOptions) {
    this.config = config
    this.options = options
    const resolved = resolveCategories(config, options.jurisdiction)
    this.state = {
      ready: false,
      isOpen: false,
      noticeOpen: false,
      decisions: defaultDecisions(resolved),
      resolved,
      storedAt: null,
      commitId: null,
    }
  }

  /**
   * Read the stored cookie and update state. Safe to call on the server
   * (no-op when `document` is unavailable). Call from a mount effect.
   */
  hydrate(): void {
    const stored = readConsent(this.options.storage)
    this.applyHydration(stored)
  }

  /**
   * Hydrate from a raw Cookie header — for server-side rendering.
   * Pass the value of the request's `cookie` header (or `undefined` if absent).
   */
  hydrateFromHeader(cookieHeader: string | undefined): void {
    const stored = parseConsentFromHeader(cookieHeader, this.options.storage)
    this.applyHydration(stored)
  }

  private applyHydration(stored: StoredConsent | null): void {
    if (stored) {
      const refresh = needsRefresh(stored, this.config)
      const wantsBanner = refresh && shouldShowBanner(this.state.resolved)
      this.state = {
        ...this.state,
        ready: true,
        isOpen: wantsBanner,
        noticeOpen: refresh && !wantsBanner && shouldShowNotice(this.state.resolved),
        decisions: mergeDecisions(this.state.resolved, stored.c),
        storedAt: stored.ts,
      }
    } else {
      const wantsBanner = shouldShowBanner(this.state.resolved)
      this.state = {
        ...this.state,
        ready: true,
        isOpen: wantsBanner,
        noticeOpen: !wantsBanner && shouldShowNotice(this.state.resolved),
      }
    }
    this.emit()
  }

  getState(): ConsentState {
    return this.state
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  grant(id: string): void {
    this.update({ [id]: true }, { commit: true })
  }

  deny(id: string): void {
    if (this.isRequired(id)) return
    this.update({ [id]: false }, { commit: true })
  }

  grantAll(): void {
    const next: Record<string, boolean> = {}
    for (const r of this.state.resolved) next[r.id] = true
    this.update(next, { close: true, commit: true })
  }

  denyAll(): void {
    const next: Record<string, boolean> = {}
    for (const r of this.state.resolved) next[r.id] = r.required
    this.update(next, { close: true, commit: true })
  }

  /**
   * Persist the decisions and close both the banner and the notice.
   *
   * `draft` is the preference modal's working set — the visitor's ticks,
   * held by the modal rather than by this store, and handed over whole when
   * they press Save. Keeping it out of the store is what makes Save one
   * answer instead of one per checkbox: the ticks never persist, never
   * activate a script, and never reach the audit log until this call. A
   * modal closed with Escape simply drops its draft, which is why nothing
   * the visitor did not confirm is stored.
   *
   * Only declared categories are read from it, and a required category is
   * forced true whatever the draft says — a disabled checkbox that was
   * tampered with, or a host passing its own object, does not get to refuse
   * what the config made mandatory.
   */
  save(draft?: Record<string, boolean>): void {
    const decisions = draft ? this.mergeDraft(draft) : this.state.decisions
    const ts = this.persist(decisions)
    this.state = {
      ...this.state,
      decisions,
      isOpen: false,
      noticeOpen: false,
      storedAt: ts,
      commitId: nextCommitId(),
    }
    this.emit()
  }

  /** Narrow a modal draft to the categories it is allowed to decide. */
  private mergeDraft(draft: Record<string, boolean>): Record<string, boolean> {
    const next = { ...this.state.decisions }
    for (const cat of this.state.resolved) {
      // Object.hasOwn, not `in`: `in` walks the prototype chain, so a draft
      // naming a category "toString" would read a function off Object.
      if (!Object.hasOwn(draft, cat.id)) continue
      next[cat.id] = cat.required ? true : draft[cat.id] === true
    }
    return next
  }

  open(): void {
    if (this.state.isOpen) return
    this.state = { ...this.state, isOpen: true }
    this.emit()
  }

  close(): void {
    if (!this.state.isOpen) return
    this.state = { ...this.state, isOpen: false }
    this.emit()
  }

  /**
   * Close the notice card without persisting. Most sites won't need this —
   * `save()` already closes the notice as part of acknowledgement. Use this
   * when you want to hide the notice without recording a decision (e.g.
   * routing away from a page where it's inappropriate to show it).
   */
  dismissNotice(): void {
    if (!this.state.noticeOpen) return
    this.state = { ...this.state, noticeOpen: false }
    this.emit()
  }

  /** Wipe stored consent and reopen the banner / notice as appropriate. */
  reset(): void {
    const wantsBanner = shouldShowBanner(this.state.resolved)
    this.state = {
      ...this.state,
      decisions: defaultDecisions(this.state.resolved),
      isOpen: wantsBanner,
      noticeOpen: !wantsBanner && shouldShowNotice(this.state.resolved),
      storedAt: null,
    }
    this.emit()
  }

  isRequired(id: string): boolean {
    return this.state.resolved.find((r) => r.id === id)?.required === true
  }

  /**
   * `commit` marks the state change as the visitor's answer, which is what
   * puts it in the audit log. Every path that persists a decision sets it,
   * because a decision that takes effect — scripts activated, Consent Mode
   * updated — and leaves no record is the one outcome a consent log must
   * never produce.
   *
   * That currently includes the preference modal's per-category checkboxes,
   * which reach `grant()`/`deny()` and persist immediately, so ticking three
   * boxes before pressing Save records three answers. Over-recording is the
   * safe side of this trade and it is where the old behaviour already sat;
   * making the modal a true draft (nothing persisted, applied or logged
   * until Save) is the real fix and needs its own decision, because it
   * changes what closing the modal with Escape does.
   */
  private update(
    partial: Record<string, boolean>,
    opts: { close?: boolean; commit?: boolean } = {},
  ): void {
    const next = { ...this.state.decisions, ...partial }
    const ts = this.persist(next)
    this.state = {
      ...this.state,
      decisions: next,
      isOpen: opts.close ? false : this.state.isOpen,
      storedAt: ts,
      commitId: opts.commit ? nextCommitId() : this.state.commitId,
    }
    this.emit()
  }

  private persist(decisions: Record<string, boolean>): number {
    const ts = Date.now()
    const stored: StoredConsent = {
      v: 1,
      c: decisions,
      pv: this.config.policy?.version ?? '0',
      ts,
      j: this.options.jurisdiction.id,
    }
    writeConsent(stored, this.options.storage)
    return ts
  }

  private emit(): void {
    if (this.options.applyEffects !== false) {
      this.options.onApply?.(this.state)
    }
    for (const fn of this.listeners) fn(this.state)
  }
}

function defaultDecisions(resolved: ResolvedCategory[]): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const r of resolved) out[r.id] = r.required ? true : r.default
  return out
}

function mergeDecisions(
  resolved: ResolvedCategory[],
  stored: Record<string, boolean>,
): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const r of resolved) {
    if (r.required) {
      out[r.id] = true
    } else if (stored[r.id] !== undefined) {
      out[r.id] = stored[r.id]!
    } else {
      out[r.id] = r.default
    }
  }
  return out
}

function needsRefresh(stored: StoredConsent, config: ConsentConfig): boolean {
  const declared = config.policy?.version
  if (!declared) return false
  return stored.pv !== declared
}

function shouldShowBanner(resolved: ResolvedCategory[]): boolean {
  return resolved.some((r) => r.mode === 'consent' && !r.required)
}

function shouldShowNotice(resolved: ResolvedCategory[]): boolean {
  return resolved.some((r) => r.mode === 'notice' && !r.required)
}
