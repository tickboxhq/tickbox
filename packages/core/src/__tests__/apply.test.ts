// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TAG_ATTRIBUTE, applyConsent } from '../apply.js'
import type { ConsentState } from '../store.js'

function makeState(
  decisions: Record<string, boolean>,
  commitId: string | null = null,
): ConsentState {
  return {
    ready: true,
    isOpen: false,
    noticeOpen: false,
    decisions,
    resolved: [],
    storedAt: 1_700_000_000_000,
    commitId,
  }
}

function blockedScript(opts: {
  category: string
  src?: string
  text?: string
  attrs?: Record<string, string>
}): HTMLScriptElement {
  const node = document.createElement('script')
  node.setAttribute('type', 'text/plain')
  node.setAttribute(TAG_ATTRIBUTE, opts.category)
  if (opts.src) node.setAttribute('src', opts.src)
  if (opts.text) node.textContent = opts.text
  for (const [k, v] of Object.entries(opts.attrs ?? {})) node.setAttribute(k, v)
  document.body.appendChild(node)
  return node
}

afterEach(() => {
  document.body.replaceChildren()
  // biome-ignore lint/suspicious/noExplicitAny: cleaning the global gtag set in tests
  ;(globalThis as any).gtag = undefined
})

describe('applyConsent — script activation', () => {
  it('rewrites a granted script to executable form', () => {
    blockedScript({ category: 'analytics', text: 'window.__analyticsRan = true' })

    applyConsent(makeState({ analytics: true }))

    const node = document.querySelector(`script[${TAG_ATTRIBUTE}="analytics"]`)
    expect(node).not.toBeNull()
    expect(node?.getAttribute('type')).toBeNull()
    expect(node?.textContent).toBe('window.__analyticsRan = true')
  })

  it('leaves a denied category as text/plain', () => {
    blockedScript({ category: 'marketing', text: 'fbq("track")' })

    applyConsent(makeState({ marketing: false }))

    const node = document.querySelector(`script[${TAG_ATTRIBUTE}="marketing"]`)
    expect(node?.getAttribute('type')).toBe('text/plain')
  })

  it('leaves a script alone when its category is absent from decisions', () => {
    blockedScript({ category: 'unknown', text: 'noop()' })

    applyConsent(makeState({}))

    expect(document.querySelector('script[type="text/plain"]')).not.toBeNull()
  })

  it('preserves src, async, defer, id and data-* attributes during rewrite', () => {
    blockedScript({
      category: 'analytics',
      src: 'https://example.com/ga.js',
      attrs: { async: '', defer: '', id: 'ga-loader', 'data-extra': 'preserve-me' },
    })

    applyConsent(makeState({ analytics: true }))

    const node = document.querySelector('#ga-loader') as HTMLScriptElement | null
    expect(node).not.toBeNull()
    expect(node?.getAttribute('src')).toBe('https://example.com/ga.js')
    expect(node?.hasAttribute('async')).toBe(true)
    expect(node?.hasAttribute('defer')).toBe(true)
    expect(node?.getAttribute('data-extra')).toBe('preserve-me')
    expect(node?.getAttribute(TAG_ATTRIBUTE)).toBe('analytics')
    expect(node?.getAttribute('type')).toBeNull()
  })

  it('activates multiple scripts in the same category', () => {
    for (let i = 0; i < 3; i++) {
      blockedScript({ category: 'analytics', attrs: { id: `ga-${i}` } })
    }

    applyConsent(makeState({ analytics: true }))

    expect(document.querySelectorAll('script[type="text/plain"]').length).toBe(0)
    expect(document.querySelectorAll(`script[${TAG_ATTRIBUTE}="analytics"]`).length).toBe(3)
  })

  it('flips only the granted category in a mixed set', () => {
    blockedScript({ category: 'analytics', attrs: { id: 'a' } })
    blockedScript({ category: 'marketing', attrs: { id: 'b' } })

    applyConsent(makeState({ analytics: true, marketing: false }))

    expect(document.getElementById('a')?.getAttribute('type')).toBeNull()
    expect(document.getElementById('b')?.getAttribute('type')).toBe('text/plain')
  })

  it('ignores scripts without data-tb-category', () => {
    const naked = document.createElement('script')
    naked.setAttribute('type', 'text/plain')
    naked.textContent = 'unrelated()'
    document.body.appendChild(naked)

    applyConsent(makeState({ analytics: true }))

    expect(document.querySelector('script[type="text/plain"]')).not.toBeNull()
  })

  it('ignores already-executable scripts (no type=text/plain)', () => {
    // Innocuous JS so happy-dom doesn't throw when it tries to execute the
    // script on insert. The point of the test is structural — applyConsent
    // shouldn't touch a script that isn't gated.
    const live = document.createElement('script')
    live.setAttribute(TAG_ATTRIBUTE, 'analytics')
    live.textContent = 'void 0'
    document.body.appendChild(live)

    applyConsent(makeState({ analytics: true }))

    expect(live.parentNode).not.toBeNull()
    expect(live.textContent).toBe('void 0')
  })
})

describe('applyConsent — Google Consent Mode v2', () => {
  it('does nothing when gtag is missing', () => {
    expect(() => applyConsent(makeState({ analytics: true }))).not.toThrow()
  })

  it('calls gtag(consent, update, ...) when gtag is on globalThis', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ analytics: true, marketing: false }))

    expect(gtag).toHaveBeenCalledOnce()
    expect(gtag.mock.calls[0]?.[0]).toBe('consent')
    expect(gtag.mock.calls[0]?.[1]).toBe('update')
  })

  it('marks all three marketing keys together (ad_storage, ad_user_data, ad_personalization)', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ marketing: true }))

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
      }),
    )
  })

  it('flips analytics_storage independently of marketing', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ analytics: true, marketing: false }))

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({
        analytics_storage: 'granted',
        ad_storage: 'denied',
      }),
    )
  })

  it('defaults functionality and personalization storage to granted when categories absent', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({}))

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({
        functionality_storage: 'granted',
        personalization_storage: 'granted',
      }),
    )
  })

  it('honors explicit functional: false', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ functional: false }))

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({ functionality_storage: 'denied' }),
    )
  })

  it('always sets security_storage to granted', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ analytics: false, marketing: false, functional: false }))

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({ security_storage: 'granted' }),
    )
  })
})

describe('applyConsent — custom Consent Mode v2 mapping', () => {
  it('routes a non-default category name to analytics_storage', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ stats: true }), {
      consentMode: { analytics_storage: { category: 'stats' } },
    })

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({ analytics_storage: 'granted' }),
    )
  })

  it('lets the user re-route ad keys to a different category', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ advertising: true }), {
      consentMode: {
        ad_storage: { category: 'advertising' },
        ad_user_data: { category: 'advertising' },
        ad_personalization: { category: 'advertising' },
      },
    })

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
      }),
    )
  })

  it('keeps default rules for keys not present in the override', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ stats: true, marketing: false }), {
      consentMode: { analytics_storage: { category: 'stats' } },
    })

    // analytics_storage uses the override (stats=true → granted),
    // ad_storage stays on the default mapping (marketing=false → denied).
    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({
        analytics_storage: 'granted',
        ad_storage: 'denied',
      }),
    )
  })

  it('removes a key from the gtag call when set to null', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ marketing: true }), {
      consentMode: {
        ad_storage: null,
        ad_user_data: null,
        ad_personalization: null,
      },
    })

    const params = gtag.mock.calls[0]?.[2] as Record<string, unknown>
    expect(params).not.toHaveProperty('ad_storage')
    expect(params).not.toHaveProperty('ad_user_data')
    expect(params).not.toHaveProperty('ad_personalization')
    expect(params).toHaveProperty('analytics_storage')
    expect(params).toHaveProperty('security_storage')
  })

  it('skips the gtag call entirely when every key is nulled', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ marketing: true }), {
      consentMode: {
        ad_storage: null,
        ad_user_data: null,
        ad_personalization: null,
        analytics_storage: null,
        functionality_storage: null,
        personalization_storage: null,
        security_storage: null,
      },
    })

    expect(gtag).not.toHaveBeenCalled()
  })

  it('respects per-rule default when category is absent from decisions', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({}), {
      consentMode: {
        analytics_storage: { category: 'stats', default: 'granted' },
      },
    })

    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({ analytics_storage: 'granted' }),
    )
  })

  it('treats a category-less rule as a static value', () => {
    const gtag = vi.fn()
    // biome-ignore lint/suspicious/noExplicitAny: assigning a global for the test
    ;(globalThis as any).gtag = gtag

    applyConsent(makeState({ marketing: true }), {
      consentMode: { ad_storage: { default: 'denied' } },
    })

    // marketing=true would normally grant ad_storage, but the override
    // strips the category and forces denied.
    expect(gtag).toHaveBeenCalledWith(
      'consent',
      'update',
      expect.objectContaining({ ad_storage: 'denied' }),
    )
  })
})

describe('applyConsent — DOM event, called directly', () => {
  // These drive applyConsent with hand-built states rather than a store, the
  // way a host with its own state machine would. `vi.resetModules()` keeps
  // each one isolated: apply.ts holds the last-dispatched commit id in
  // module scope, and these tests reuse literal ids.
  beforeEach(() => {
    vi.resetModules()
  })

  it('dispatches tickbox:consent-changed with decisions in detail', async () => {
    const { applyConsent: apply } = await import('../apply.js')
    const listener = vi.fn()
    document.addEventListener('tickbox:consent-changed', listener)

    const decisions = { domEventTest: true, marketing: false }
    apply(makeState(decisions, 'commit-a'))

    expect(listener).toHaveBeenCalledOnce()
    const event = listener.mock.calls[0]?.[0] as CustomEvent
    expect(event.type).toBe('tickbox:consent-changed')
    expect(event.detail.decisions).toEqual(decisions)
    expect(event.detail.ts).toBe(1_700_000_000_000)

    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('does NOT dispatch for a state carrying no commit id', async () => {
    // A state that cannot say whether the visitor answered is not evidence
    // that they did. Covers hydration, open/close, and any host state built
    // without a store.
    const { applyConsent: apply } = await import('../apply.js')
    const listener = vi.fn()
    document.addEventListener('tickbox:consent-changed', listener)

    apply(makeState({ noCommit: true }))
    apply(makeState({ noCommit: false }))
    apply(makeState({ noCommit: true }))

    expect(listener).not.toHaveBeenCalled()
    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('does NOT re-dispatch the same commit', async () => {
    // Hydrate-then-open-then-close: the store emits repeatedly off one
    // answer, and a listener should hear it once.
    const { applyConsent: apply } = await import('../apply.js')
    const listener = vi.fn()
    document.addEventListener('tickbox:consent-changed', listener)

    const decisions = { dedupTest: true }
    apply(makeState(decisions, 'commit-b'))
    apply(makeState(decisions, 'commit-b'))
    apply(makeState(decisions, 'commit-b'))

    expect(listener).toHaveBeenCalledOnce()
    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('dispatches once per commit, including repeats of the same answer', async () => {
    const { applyConsent: apply } = await import('../apply.js')
    const listener = vi.fn()
    document.addEventListener('tickbox:consent-changed', listener)

    apply(makeState({ perCommit: false }, 'commit-c1'))
    apply(makeState({ perCommit: false }, 'commit-c2'))
    apply(makeState({ perCommit: true }, 'commit-c3'))

    expect(listener).toHaveBeenCalledTimes(3)
    document.removeEventListener('tickbox:consent-changed', listener)
  })
})

/**
 * The commit signal, driven through a real store rather than hand-built
 * states — the bug these cover only appears in production wiring, where
 * `onApply: applyConsent` sees every emit the store makes, not just the
 * ones a test chooses to forward.
 *
 * `vi.resetModules()` per test is load-bearing: apply.ts keeps the
 * last-dispatched commit in module scope, so without a fresh module a
 * counter left behind by an earlier test decides whether this one's
 * hydration dispatches.
 */
describe('applyConsent — commit signal', () => {
  const config = {
    jurisdiction: 'auto' as const,
    policy: { version: '2026-12-26', url: '/privacy' },
    categories: {
      necessary: { required: true },
      analytics: { vendors: ['google-analytics'] },
      marketing: { vendors: ['meta-pixel'] },
    },
  }

  beforeEach(() => {
    vi.resetModules()
    document.cookie = '__tb_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })

  afterEach(() => {
    document.cookie = '__tb_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })

  async function freshStore() {
    const { applyConsent } = await import('../apply.js')
    const { ConsentStore } = await import('../store.js')
    const { EU_GDPR } = await import('../jurisdictions/index.js')
    const listener = vi.fn()
    document.addEventListener('tickbox:consent-changed', listener)
    const store = new ConsentStore(config, {
      jurisdiction: EU_GDPR,
      onApply: (s) => applyConsent(s),
    })
    store.hydrate()
    listener.mockClear() // hydration is the baseline, never a decision
    return { store, listener }
  }

  it('dispatches when a first-time visitor rejects everything', async () => {
    // The regression this whole change exists for. Under an opt-in
    // jurisdiction every non-required category already defaults to false,
    // so denyAll() produces a decisions object byte-identical to the
    // pre-answer defaults. Keyed on decisions, that looked like "nothing
    // changed" and the rejection never reached the audit log.
    const { store, listener } = await freshStore()

    store.denyAll()

    expect(listener).toHaveBeenCalledOnce()
    const event = listener.mock.calls[0]?.[0] as CustomEvent
    expect(event.detail.decisions).toEqual({
      necessary: true,
      analytics: false,
      marketing: false,
    })
    expect(event.detail.ts).toBe(store.getState().storedAt)

    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('dispatches when a first-time visitor accepts everything', async () => {
    // Never broken — accepting differs from the defaults, so the old
    // decisions-keyed check caught it. Here to prove the new signal did not
    // trade one missing case for another.
    const { store, listener } = await freshStore()

    store.grantAll()

    expect(listener).toHaveBeenCalledOnce()
    const event = listener.mock.calls[0]?.[0] as CustomEvent
    expect(event.detail.decisions).toEqual({
      necessary: true,
      analytics: true,
      marketing: true,
    })

    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('records a per-category grant as an answer', async () => {
    // grant()/deny() are the headless adapters' primary API: for a host
    // rendering its own UI, grant('analytics') IS the visitor answering, and
    // it persists and applies immediately. Anything that takes effect has to
    // leave a record, so these commit.
    //
    // The consequence, inherited rather than chosen: banner-default's
    // preference modal wires its checkboxes straight to grant()/deny(), so
    // ticking three boxes before pressing Save records four answers. Making
    // the modal a true draft — nothing persisted, applied or logged until
    // Save — is the fix, and it changes what closing with Escape does, so it
    // is a product decision rather than a correction to make here.
    const { store, listener } = await freshStore()

    store.grant('analytics')
    expect(listener).toHaveBeenCalledOnce()

    store.save()
    expect(listener).toHaveBeenCalledTimes(2)

    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('dispatches once per commit, even when the decisions are unchanged', async () => {
    // Re-rejecting after reopening the banner is a second, separately
    // evidenced refusal, not a duplicate to suppress.
    const { store, listener } = await freshStore()

    store.denyAll()
    store.open()
    store.denyAll()

    expect(listener).toHaveBeenCalledTimes(2)

    document.removeEventListener('tickbox:consent-changed', listener)
  })

  it('does not dispatch for opening or closing the banner', async () => {
    const { store, listener } = await freshStore()

    store.open()
    store.close()
    store.open()

    expect(listener).not.toHaveBeenCalled()

    document.removeEventListener('tickbox:consent-changed', listener)
  })
})

describe('applyConsent — two stores on one page', () => {
  // Unsupported (two stores over one cookie disagree by construction) but
  // the way it used to fail was silent and in the worst direction: with only
  // the most recent commit id remembered, A's answer was re-broadcast the
  // moment anything re-emitted A's state after B had committed, duplicating
  // a record in the audit log.
  const config = {
    jurisdiction: 'auto' as const,
    policy: { version: '2026-12-26', url: '/privacy' },
    categories: { necessary: { required: true }, analytics: { vendors: ['google-analytics'] } },
  }

  beforeEach(() => {
    vi.resetModules()
    document.cookie = '__tb_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })

  afterEach(() => {
    document.cookie = '__tb_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  })

  it('never replays a commit after another store commits', async () => {
    const { applyConsent: apply } = await import('../apply.js')
    const { ConsentStore } = await import('../store.js')
    const { EU_GDPR } = await import('../jurisdictions/index.js')

    const listener = vi.fn()
    document.addEventListener('tickbox:consent-changed', listener)

    const opts = { jurisdiction: EU_GDPR, onApply: (s: never) => apply(s) }
    const a = new ConsentStore(config, opts)
    const b = new ConsentStore(config, opts)
    a.hydrate()
    b.hydrate()
    listener.mockClear()

    a.grantAll()
    b.denyAll()
    a.open() // re-emits A's state, still carrying A's commit id

    expect(listener).toHaveBeenCalledTimes(2)

    document.removeEventListener('tickbox:consent-changed', listener)
  })
})
