// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineConsent } from '../define-consent.js'
import { EU_GDPR } from '../jurisdictions/eu-gdpr.js'
import { UK_DUAA } from '../jurisdictions/uk-duaa.js'
import { ConsentStore } from '../store.js'
import type { ConsentConfig } from '../types.js'

beforeEach(() => {
  // jsdom-style document is available via happy-dom
  document.cookie = '__tb_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})

afterEach(() => {
  document.cookie = '__tb_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})

describe('ConsentStore — banner / notice flags', () => {
  it('opens consent banner on first visit when consent-mode categories exist', () => {
    const config = defineConsent({
      jurisdiction: EU_GDPR,
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['google-analytics'], default: false },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: EU_GDPR, applyEffects: false })
    store.hydrate()
    const state = store.getState()
    expect(state.ready).toBe(true)
    expect(state.isOpen).toBe(true)
    expect(state.noticeOpen).toBe(false)
  })

  it('opens notice card on first visit when only notice-mode categories exist', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    store.hydrate()
    const state = store.getState()
    expect(state.ready).toBe(true)
    expect(state.isOpen).toBe(false)
    expect(state.noticeOpen).toBe(true)
  })

  it('prefers consent banner over notice card when both modes are present', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
        marketing: { vendors: ['google-ads'], default: false },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    store.hydrate()
    const state = store.getState()
    expect(state.isOpen).toBe(true)
    expect(state.noticeOpen).toBe(false)
  })

  it('shows neither flag when only required (always-mode) categories exist', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      categories: {
        necessary: { required: true },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    store.hydrate()
    const state = store.getState()
    expect(state.isOpen).toBe(false)
    expect(state.noticeOpen).toBe(false)
  })

  it('save() closes both banner and notice and persists timestamp', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    store.hydrate()
    expect(store.getState().noticeOpen).toBe(true)
    store.save()
    const state = store.getState()
    expect(state.noticeOpen).toBe(false)
    expect(state.isOpen).toBe(false)
    expect(state.storedAt).not.toBeNull()
  })

  it('does not reopen notice after a previous decision was stored', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      policy: { version: '1' },
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const first = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    first.hydrate()
    first.save()
    // Fresh store reading the cookie the first one wrote.
    const second = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    second.hydrate()
    const state = second.getState()
    expect(state.noticeOpen).toBe(false)
    expect(state.isOpen).toBe(false)
    expect(state.storedAt).not.toBeNull()
  })

  it('reopens notice when policy version changes', () => {
    const v1 = defineConsent({
      jurisdiction: UK_DUAA,
      policy: { version: '1' },
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const first = new ConsentStore(v1, { jurisdiction: UK_DUAA, applyEffects: false })
    first.hydrate()
    first.save()

    const v2 = defineConsent({
      jurisdiction: UK_DUAA,
      policy: { version: '2' },
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const second = new ConsentStore(v2, { jurisdiction: UK_DUAA, applyEffects: false })
    second.hydrate()
    expect(second.getState().noticeOpen).toBe(true)
  })

  it('dismissNotice() closes notice without persisting', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    store.hydrate()
    expect(store.getState().noticeOpen).toBe(true)
    store.dismissNotice()
    const state = store.getState()
    expect(state.noticeOpen).toBe(false)
    expect(state.storedAt).toBeNull()
  })

  it('reset() reopens whichever flag applies', () => {
    const config = defineConsent({
      jurisdiction: UK_DUAA,
      categories: {
        necessary: { required: true },
        analytics: { vendors: ['plausible'], default: true },
      },
    })
    const store = new ConsentStore(config, { jurisdiction: UK_DUAA, applyEffects: false })
    store.hydrate()
    store.save()
    store.reset()
    const state = store.getState()
    expect(state.noticeOpen).toBe(true)
    expect(state.isOpen).toBe(false)
    expect(state.storedAt).toBeNull()
  })
})

describe('save(partial) — committing a preference draft', () => {
  // The preference modal holds the visitor's ticks as its own draft and
  // hands the whole set over on Save. A draft is interface state: it no more
  // belongs in the consent store than an unsubmitted form belongs in a
  // database, and keeping it out is what makes Save a single answer rather
  // than one per checkbox.
  const config: ConsentConfig = {
    jurisdiction: EU_GDPR,
    policy: { version: '2026-12-26', url: '/privacy' },
    categories: {
      necessary: { required: true },
      analytics: { vendors: ['google-analytics'] },
      marketing: { vendors: ['meta-pixel'] },
    },
  }

  function store() {
    const s = new ConsentStore(config, { jurisdiction: EU_GDPR })
    s.hydrate()
    return s
  }

  it('merges the draft into the decisions', () => {
    const s = store()
    s.save({ analytics: true })
    expect(s.getState().decisions).toEqual({
      necessary: true,
      analytics: true,
      marketing: false,
    })
  })

  it('records exactly one answer however many categories the draft carries', () => {
    const s = store()
    const before = s.getState().commitId
    s.save({ analytics: true, marketing: true })
    const after = s.getState().commitId
    expect(before).toBeNull()
    expect(after).not.toBeNull()
    // One id for the whole Save. Three ticks used to mean three records.
    s.save({ analytics: false })
    expect(s.getState().commitId).not.toBe(after)
  })

  it('persists the merged decisions to the cookie', () => {
    const s = store()
    s.save({ analytics: true })
    const fresh = new ConsentStore(config, { jurisdiction: EU_GDPR })
    fresh.hydrate()
    expect(fresh.getState().decisions.analytics).toBe(true)
  })

  it('refuses to deny a required category', () => {
    // A draft arrives from a checkbox that should have been disabled, or from
    // a host passing its own object. Either way a required category is not
    // the visitor's to refuse.
    const s = store()
    s.save({ necessary: false, analytics: true })
    expect(s.getState().decisions.necessary).toBe(true)
    expect(s.getState().decisions.analytics).toBe(true)
  })

  it('closes the banner and the notice, like a bare save()', () => {
    const s = store()
    s.open()
    s.save({ analytics: true })
    expect(s.getState().isOpen).toBe(false)
    expect(s.getState().noticeOpen).toBe(false)
  })

  it('ignores categories the config does not declare', () => {
    const s = store()
    s.save({ notACategory: true })
    expect(s.getState().decisions.notACategory).toBeUndefined()
  })
})
