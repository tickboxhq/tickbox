# Changelog

Versions follow [Semantic Versioning](https://semver.org/) and the [Keep a Changelog](https://keepachangelog.com/) format.

## [Unreleased]

### Fixed
- **Consent decisions were recorded asymmetrically: acceptances reached the audit log, refusals did not.** `applyConsent` keyed the `tickbox:consent-changed` event on `JSON.stringify(state.decisions)`, so it dispatched only when the decisions object changed. Under an opt-in jurisdiction every optional category already defaults to `false`, so a first-time visitor pressing "Reject all" produced decisions byte-identical to the ones they were shown — the key matched, no event fired, and `@tickboxhq/cloud` wrote no record. Accepting changes the decisions, so it logged normally. A DUAA notice acknowledgement ("Got it") and a Save over untouched defaults were lost the same way.

  `ConsentState` now carries `commitId`, an opaque process-unique string set by `save()`, `grantAll()`, `denyAll()`, `grant()` and `deny()` — every path that persists a decision — and `null` until the visitor commits one. The event keys on that. An id rather than a counter because a counter restarts at zero for each new store, so a remounted provider (React StrictMode double-mounts in development) would hand `applyConsent` a value it had already seen and either lose a real commit or invent one. `reset()` and `dismissNotice()` leave it alone: the first reopens the banner, where the answer that follows is the record, and the second is documented as closing the notice *without* recording a decision.

  `applyConsent` remembers every id it has dispatched, not just the most recent. Remembering only the last one replayed a stale commit whenever two stores interleaved — A commits, B commits, then anything that re-emits A's state (opening its banner) broadcasts A's answer a second time, since it no longer matches the last id seen. Two stores over one cookie is unsupported, but a duplicated record asserts a decision the visitor made once as though they made it twice, which is a worse fault in an audit log than a missing one.

  Sites using `@tickboxhq/cloud` have audit logs that under-record refusals before this version, and the missing records cannot be backfilled.

### Changed
- `applyConsent` no longer dispatches `tickbox:consent-changed` for a `ConsentState` a host built itself rather than taking from a `ConsentStore`: with no `commitId` it cannot say whether the visitor answered, and it is not treated as evidence that they did. Hosts driving `applyConsent` directly must carry the store's `commitId` through, or set one of their own per committed answer.

- **The preference modal is now a draft.** Its checkboxes used to call `grant()`/`deny()`, which persist the cookie and apply the effects immediately, so a visitor who ticked "analytics" and then closed the modal with Escape had the script running and consent stored for a decision they never confirmed — and ticking three boxes before Save recorded four separate answers. The modal now holds the ticks itself and hands the whole set to `save(draft)` on Save: one answer, whatever was ticked. Dismissing the modal discards the draft, so **closing with Escape or ✕ no longer keeps unsaved toggles** — the visible behaviour change, and the point of it. Applied across all three surfaces (vanilla, React, Vue).

  `ConsentStore.save()` accepts an optional draft: declared categories only, and a required category is forced `true` whatever the draft says, so a tampered-with disabled checkbox cannot refuse what the config made mandatory. `ConsentApi['save']` in `@tickboxhq/react` and `@tickboxhq/vue` widened to match; existing zero-argument calls are unaffected.

### Known issues
- The notice's opt-out button records two answers for one click (`deny()` then `save()`). `@tickboxhq/cloud` collapses them before they reach the API, so cloud-tier logs are unaffected, but a host listening to the DOM event directly will see both.

## [1.0.1] - 2026-08-11

### Fixed
- `<ConsentBannerDefault>` ballooned to over half the screen on phones. The mobile media query switches the banner to a column but kept the desktop `flex: 1 1 320px` on `.tb-banner-text` — in column flow that 320px flex-basis becomes *height*, so the text block claimed 320px of empty space (observed live: a 527px banner on a 390×844 viewport, blocking the page's primary actions). The basis is now reset on mobile, the buttons share a wrapping row instead of stacking full-width (Reject stays first, styling identical), padding and gap tighten to phone scale, and the `branding` negative margins are retuned to match. Result: ~230px on a 390px-wide phone, desktop layout unchanged.

## [1.0.0] - 2026-05-29

First stable release. The public API across `@tickboxhq/{core,react,vue,nuxt,banner-default,cli,cloud}` is now considered stable and follows semver — breaking changes mean a 2.0. No code changes from 0.1.3; this is a confidence/commitment bump alongside the cloud tier going commercially live (paid plans, dashboard, audit log). The OSS SDK remains MIT and fully usable without the cloud.

### Notes
- Everything shipped across the 0.0.x → 0.1.x line is included: UK_DUAA + EU_GDPR jurisdictions, PECR-correct script gating, Google Consent Mode v2, AI-training opt-out generators, the headless React/Vue/Nuxt adapters, the drop-in `banner-default` (banner + notice, 9 locales, remote theming, optional `branding`), the `cli` (`init` / `scan` / `validate`), and the opt-in `cloud` beacon.

## [0.1.3] - 2026-05-20

### Fixed
- The `branding` line on `<ConsentBannerDefault>` had too much breathing room: the parent flex container contributes a 16 px gap above the credit, and the banner card adds another 16 px bottom padding under it. Negative margins (-12 top, -10 bottom) collapse those back to a tight ~4 px / 6 px ring so "Powered by Tickbox" sits as a discreet footer line rather than a floating banner of its own.

## [0.1.2] - 2026-05-20

### Fixed
- `branding` (introduced in 0.1.1) was rendering inline with the action buttons on the wide banner — `.tb-banner` is a wrapping flex row, so `.tb-branding` became a third flex item next to "Accept all" rather than a footer line. Now it forces its own row via `flex-basis: 100%` (no-op on the block-flow notice, where the existing top margin handles the spacing) and drops to centred, low-opacity, padded so it sits as an unobtrusive credit line below the controls instead of crashing the layout.

## [0.1.1] - 2026-05-20

### Added
- **`branding` prop** on `<ConsentBannerDefault>` and `<ConsentNoticeDefault>` (React + Vue). Off by default. When `branding` is set, the component renders a small "Powered by Tickbox" link to tickbox.dev under the actions. Local-only — deliberately not part of the remote-theme payload, since whether to credit the SDK is a code-level call, not a marketing-team one.
- **Remote-theme support on `<ConsentNoticeDefault>`** (React + Vue). The notice now accepts `siteId` and `cloudEndpoint` props the same way the banner does: synchronous cache prime on first paint, background refetch, colours applied via CSS custom properties, copy merged on top of the locale pack. Sites that show only a `notice`-mode consent surface can now have their copy + colours edited from the dashboard without a redeploy.

### Changed
- Bundle-size budgets bumped to absorb the new notice theme-fetcher logic: react banner-default 11.5 → 12.5 KB, vue banner-default 10.5 → 13 KB. Still well under typical app-JS budgets.

## [0.1.0] - 2026-05-19

The cloud tier lands. The OSS SDK still runs entirely locally; this release adds the opt-in beacon the hosted audit log depends on, the `tickbox init` scaffold, and a real-browser smoke test guarding the script-gating path. Minor bump because `@tickboxhq/cloud` is a new public surface the platform now builds on.

### Added
- **`@tickboxhq/cloud`** — opt-in npm package that POSTs every consent decision to `api.tickbox.dev/v1/events`. One call at app startup (`installBeacon(config)`) subscribes to the SDK's `tickbox:consent-changed` DOM event, sends a minimal payload (`visitorHash`, `jurisdiction`, `policyVersion`, `decisions`), and falls back to a 24-hour localStorage retry queue on transient failures. SSR-safe, ~3.6 KB ESM, depends only on `@tickboxhq/core`. The OSS SDK still runs entirely locally without this package installed — cloud is strictly opt-in. 8 vitest cases covering happy-path send, retry-queue, 4xx vs 5xx behaviour, missing-key no-op, queue-flush-on-install and listener cleanup. Plugs into the existing `cloud: { apiKey, endpoint }` shape on `ConsentConfig`.
- **`tickbox init`** — interactive scaffold for `consent.config.ts`. Prompts for jurisdiction (UK_DUAA / EU_GDPR / `auto` / custom), vendor groups (multi-select sourced from the same `vendors.ts` registry as docs.tickbox.dev), privacy policy URL, framework adapter, and the optional drop-in styled banner. Writes a working config plus runs `pnpm/npm/yarn/bun add` for the chosen SDK packages when a lockfile is detected. Refuses to overwrite an existing `consent.config.ts` without confirmation, refuses to run outside a project root. Snapshot-tested across six representative input combinations; every generated config passes `tickbox validate`.
- `@tickboxhq/core` now re-exports the vendor-group constants (`PRIVACY_FRIENDLY_ANALYTICS`, `ADVERTISING_VENDORS`, `SESSION_REPLAY_VENDORS`, `CDP_AND_PRODUCT_ANALYTICS`, `MARKETING_AUTOMATION`, `CHAT_WIDGETS`, `AI_TRAINING_CRAWLERS`, `ALL_TRACKING_VENDORS`) directly from the package root so generated configs can `import { PRIVACY_FRIENDLY_ANALYTICS } from '@tickboxhq/core'` without the `/jurisdictions` subpath.
- **Tier-1 integration test** — a private `@tickboxhq/integration-tests` package runs one Playwright smoke test against `examples/vanilla/uk-pecr-google-analytics` in a real browser: the deny path makes zero requests to Google's tag servers and the gated `<script>` tags stay inert; the accept path loads `gtag/js` and flips Consent Mode v2 `analytics_storage` to `granted`. Catches the regression class unit tests can't (a tag firing pre-consent). Runs in its own push-to-main workflow, kept out of the main `pnpm test`.

## [0.0.17] - 2026-05-09

### Added
- `@tickboxhq/banner-default`: Ukrainian (`uk`) translation. `<ConsentBannerDefault locale="uk" />` and `<ConsentNoticeDefault locale="uk" />` render the banner and notice in Ukrainian. `'uk-UA'` falls back to `'uk'` via the existing BCP-47 prefix logic. The locale list is now nine: en, de, fr, es, it, nl, pt, pl, uk.

## [0.0.16] - 2026-05-09

### Added
- **API reference** at [docs.tickbox.dev/api/](https://docs.tickbox.dev/api/) — auto-generated from JSDoc/TSDoc with `starlight-typedoc`. Covers `@tickboxhq/core`, `@tickboxhq/react`, `@tickboxhq/vue`, and both sub-entries of `@tickboxhq/banner-default`. 64 pages: classes, functions, type aliases, props.
- **Supported vendors page** at [docs.tickbox.dev/concepts/vendors/](https://docs.tickbox.dev/concepts/vendors/) — auto-generated from `packages/core/src/jurisdictions/vendors.ts` on every docs build. Lists all 73 known vendor identifiers grouped by category (privacy-friendly analytics, advertising, session replay, CDP/product analytics, marketing automation, chat widgets, AI training crawlers). Closes the long-standing "what strings can I put in `vendors: [...]`?" gap.

### Changed
- **`JurisdictionId`** dropped the unshipped `'US_CA'` and `'CCPA'` placeholders. Type now reflects what actually ships: `'UK_DUAA' | 'EU_GDPR' | (string & {})`. Add custom IDs as needed; we'll add `US_CA` back when we actually ship the preset.

## [0.0.15] - 2026-05-09

### Added
- `@tickboxhq/banner-default`: built-in translations for **8 locales** — `en`, `de`, `fr`, `es`, `it`, `nl`, `pt`, `pl`. Pass `locale="de"` (or any BCP-47 tag like `'fr-CH'`) on `<ConsentBannerDefault>` and `<ConsentNoticeDefault>`. Pass `locale="auto"` to read `navigator.language` at render time. Locale selection layers under the existing `copy` prop so single-string overrides still work on top of any language. New exports from both sub-entries: `locales`, `resolveLocalePack`, `LocalePack`. 14 new tests.
- Locale resolution falls back from full BCP-47 tag (`pt-BR`) to language prefix (`pt`), then to English. Unknown locales return English without throwing — translation gaps degrade gracefully.

### Fixed
- Banner stretched edge-to-edge on wide screens. Added `max-width: 1100px` plus `margin-inline: auto` so the banner stays centred and readable on ultrawide displays.
- Privacy policy link sat on a different baseline from the action buttons. Added `align-items: center` to `.tb-banner-actions`.

## [0.0.13] - 2026-05-08

### Added
- New package: `@tickboxhq/banner-default` — drop-in styled `<ConsentBannerDefault>` and `<ConsentNoticeDefault>` components for sites that don't want to design their own consent UI. GitHub-ish look (system font, 6px corners, subtle border + soft shadow), light/dark via `prefers-color-scheme`, themeable through CSS custom properties. Two sub-entries: `@tickboxhq/banner-default/react` and `@tickboxhq/banner-default/vue`. Customise modal with per-category toggles, focus trap and Escape-to-close.
- New `ConsentSlotApi` type exported from `@tickboxhq/vue` — describes the snapshot of plain values passed to `<ConsentBanner>` and `<ConsentNotice>` slot scopes (distinct from `ConsentApi`, which is the reactive shape returned by `useConsent()`).
- 15 tests covering banner render, modal toggle, copy overrides, the consent-banner-priority rule, and a regression test for the Vue customise click.

### Fixed
- **Equal-prominence design for Accept All / Reject All.** Previous v0.0.12 release styled Accept All as a primary button (dark grey) and Reject All as secondary (white with border), which violates UK ICO and EU EDPB guidance treating unequal visual weight on consent buttons as a dark pattern. Both buttons now use the new `.tb-btn-equal` class with identical styling. Customise is rendered as a ghost button to differentiate it as a different *kind* of action. README documents the rule and how to brand-style without breaking it.
- Vue `<ConsentBannerDefault>` modal didn't open when Customise was clicked. The `showModal` ref lived in the outer component's setup, but the slot-only render boundary didn't track it. Fixed by extracting an inner `BannerInner` component that owns the state in the same scope as the render.
- Vue `<ConsentBanner>` slot now exposes `noticeOpen` and `dismissNotice` for parity with `<ConsentNotice>` (was missing despite being in the type).
- Vue banner-default no longer accesses `.value` on slot api fields — the `<ConsentBanner>` and `<ConsentNotice>` slots pass unwrapped snapshots, not refs. The old code happened to type-check via the misnamed `ConsentApi` type but would have crashed at runtime had a user ever opened the customise modal.

## [0.0.11] - 2026-05-07

### Added
- First-class support for `notice`-mode UI. New `ConsentState.noticeOpen` flag is set on first visit when a site has only `notice`-mode categories (e.g. UK DUAA-exempt analytics like Plausible / GoatCounter). The consent banner takes priority when both modes are present, so the two flags are mutually exclusive.
- New `dismissNotice()` method on `ConsentStore` — closes the notice without persisting a decision.
- New components: `<ConsentNotice>` in `@tickboxhq/react` and `@tickboxhq/vue`. Same headless render-prop pattern as `<ConsentBanner>`, but gates on `noticeOpen` instead of `isOpen`.
- `@tickboxhq/nuxt` auto-registers `<ConsentNotice>` alongside `<ConsentBanner>`.
- `useConsent()` returns `noticeOpen` and `dismissNotice` (React + Vue).
- 9 new tests in `@tickboxhq/core` covering notice-mode behaviour: first-visit notice, banner-over-notice priority, save closing both, return-visit suppression, policy-version refresh reopening notice, dismiss-without-persist, reset reopening the right flag.

### Changed
- `reset()` now reopens whichever flag applies (banner if there's a consent-mode category, otherwise notice). Previously it always reopened the banner even on notice-only sites.

## [0.0.10] - 2026-05-06

### Fixed
- `@tickboxhq/nuxt`: probe `.ts` / `.mts` / `.mjs` / `.js` / `.cjs` when resolving the user's `consent.config` path, so the Nitro `/ai.txt` route handler can import a TypeScript config at runtime. Vite handles extension resolution at build time but Nitro's runtime ESM loader is strict — this only surfaced when `/ai.txt` was hit in dev with a real `.ts` config.

## [0.0.9] - 2026-05-06

### Fixed
- `@tickboxhq/nuxt`: register a Nitro-specific alias `#tickbox-config` for the `/ai.txt` server route. Nuxt's impound plugin blocks `#build/*` aliases in server runtime, so the previous build threw `RollupError: Vue app aliases are not allowed in server runtime`. The Vue plugin still uses `#build/tickbox-config` (works fine in client context); the server route uses the new alias. One file on disk, two aliases.

## [0.0.8] - 2026-05-06

### Added
- New package: `@tickboxhq/cli`. Two commands:
  - `tickbox scan <url>` — fetches a page and lists tracking vendors detected in the HTML response. ~50 vendor patterns covered (GA, GTM, Meta, TikTok, LinkedIn, Bing UET, Plausible, Fathom, GoatCounter, Hotjar, FullStory, Microsoft Clarity, Mixpanel, Amplitude, PostHog, Heap, HubSpot, Klaviyo, Iterable, Braze, Intercom, Drift, Crisp, etc.). Maps each to a Tickbox category and reports its mode under UK_DUAA.
  - `tickbox validate [path]` — loads a compiled `.js` / `.mjs` consent config and reports issues (missing `policy.version`, undeclared categories referenced from `consentMode`, required categories with `default: false`, unknown gtag keys).
- 10 new tests for vendor pattern matching.

## [0.0.7] - 2026-05-06

### Added
- `ConsentConfig.consentMode` — override which Tickbox categories drive which Google Consent Mode v2 keys. Useful when your project uses category names other than the defaults (`marketing`, `analytics`, `functional`, `preferences`). Setting a key to `null` removes it from the `gtag('consent','update', ...)` call entirely.
- New exports from `@tickboxhq/core`: `ConsentModeMapping`, `ConsentModeRule`, `GtagConsentKey`, `ApplyOptions`.
- 7 new tests for the configurable mapping.
- React, Vue and Nuxt providers thread `config.consentMode` through to `applyConsent` automatically.

### Changed
- Bumped core bundle budget from 15 KB to 18 KB to give headroom (current core size ~15.1 KB after the mapping logic).

## [0.0.6] - 2026-05-06

### Added
- AI training opt-out generators in `@tickboxhq/core`:
  - `generateAiTxt(config, options)` — Spawning.ai-format `/ai.txt` content. Disallow by default, Allow on explicit opt-in.
  - `generateAiBotRobotsRules(config)` — `robots.txt` fragment with User-agent + Disallow rules for each AI training crawler.
- `@tickboxhq/nuxt` auto-registers a Nitro route at `/ai.txt`. Disable with `tickbox: { aiTxt: false }`.
- Three new example scenarios:
  - `examples/vanilla/ai-training-optout/` — build-time generator script.
  - `examples/nextjs/ai-training-optout/` — App Router route handler at `app/ai.txt/route.ts`.
  - `examples/nuxt/ai-training-optout/` — auto-registered via the module.
- 14 new tests for the generators.

## [0.0.5] - 2026-05-06

### Added
- Full test coverage for `apply.ts` (16 cases): script activation, Google Consent Mode v2 mapping, `tickbox:consent-changed` event dispatch. Adds `happy-dom` as a core devDependency.

## [0.0.4] - 2026-05-06

### Added
- GitHub Actions CI: lint, build, typecheck, test, bundle-size check on every PR and push to main.
- GitHub Actions release workflow: triggered by `v*` tag pushes. Builds, verifies, publishes all packages to npm with `--provenance` attestations, creates a GitHub release with auto-generated notes.
- `scripts/bump-version.sh` — lockstep version bump + tag creation.
- `scripts/check-bundle-sizes.sh` — portable bash, runs locally and in CI.

### Changed
- CI orders `pnpm build` before `pnpm typecheck` so workspace symlinks have their `dist/` d.ts files in place when `tsc` resolves them.

## [0.0.3] - 2026-05-06 [withdrawn]

Tagged but never published — CI failed before the publish step due to a `dist/` resolution issue in workspace dependencies. Fixed in 0.0.4.

## [0.0.2] - 2026-05-06 [withdrawn]

Tagged but never published — `bump-version.sh` produced multi-line `files` arrays in `package.json`, which Biome flagged. Fixed by piping `pnpm lint:fix` into the bump script. Released as 0.0.4.

## [0.0.1] - 2026-05-06

### Added

First public release. Five packages:

- `@tickboxhq/core` — types, jurisdictions, store, side-effects.
- `@tickboxhq/react` — `<ConsentProvider>`, `useConsent`, headless `<ConsentBanner>`.
- `@tickboxhq/vue` — `<ConsentProvider>`, `useConsent`, headless `<ConsentBanner>`.
- `@tickboxhq/nuxt` — Nuxt module that auto-imports `useConsent`, auto-registers `<ConsentBanner>`, reads the consent cookie on the server via `useRequestHeaders`.

Key features:

- Three-mode consent model: `consent`, `notice`, `always`.
- Built-in `UK_DUAA` jurisdiction preset implementing the Data (Use and Access) Act 2025 statistical-purposes exemption — privacy-friendly analytics resolve to `notice` mode (no banner, just an opt-out).
- Built-in `EU_GDPR` jurisdiction preset (conservative — everything resolves to `consent`).
- Vendor classification catalogue: ~110 known vendors across advertising, session replay, CDP, marketing automation, chat widgets, AI training crawlers, and privacy-friendly analytics.
- Cookie storage with versioned schema (SameSite=Lax, Secure on HTTPS).
- Script tag gating via `<script type="text/plain" data-tb-category="X">`.
- Google Consent Mode v2 integration on every consent change.
- `tickbox:consent-changed` DOM event for custom integrations.
- SSR cookie reading in the Nuxt module.

[0.0.10]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.10
[0.0.9]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.9
[0.0.8]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.8
[0.0.7]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.7
[0.0.6]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.6
[0.0.5]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.5
[0.0.4]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.4
[0.0.1]: https://github.com/tickboxhq/tickbox/releases/tag/v0.0.1
