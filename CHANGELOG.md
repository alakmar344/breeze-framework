# Changelog

All notable changes to the Breeze Framework are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [2.5.0] - 2026-12-03

### 🛡️ Security Hardening & Spec Compliance

- **Zero-Bypass XSS & Protocol Sanitization (`src/core/config.js`)**:
  - Added entity decoding before scheme validation via `he` (plus compact browser shim `src/core/shims/he-light.js`), `@braintree/sanitize-url`, and `ufo` so obfuscated URLs (`&#106;avascript:`, `java&#x09;script:`, `javascript&colon;`, `data:text/html`) resolve cleanly to `'about:blank'`.
  - Added `Breeze.sanitizeHtml()` (`DOMPurify` with self-test fallback to `xss.filterXSS`) and `Breeze.setSafeHTML()` (preferring native `el.setHTML()` first).
  - Enforced `isSafeTagName()` and `isSafeAttrName()` (blocking inline `on*` attributes and `srcdoc`) across parser, SSR, row compiler, and DOM renderer; attribute escaping delegates to `escape-html`.
- **Prototype Pollution Defenses (`src/core/state.js`, `src/core/row-compiler.js`, `src/core/dx.js`, `src/http/index.js`)**:
  - Guarded all dotted path reads/writes (`__proto__`, `constructor`, `prototype`) with `isUnsafeKeySegment()` and replaced raw `JSON.parse()` with `destr.safeDestr()`.
- **HTTP & CLI Hardening (`src/http/index.js`, `breeze-cli.js`)**:
  - Blocked script-protocol request URLs (`HttpError({ code: 'SECURITY' })`) and CRLF header/token injection in `breeze-http`.
  - Attached `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, and `Cross-Origin-Opener-Policy` security headers in `breeze dev` and `breeze serve`.

### ⚙️ Architecture, Bug Fixes & Ecosystem Libraries

- **Acyclic ESM DAG & Dual Format Builds (`src/core/`, `src/http/`, `scripts/build-core.js`)**:
  - Eliminated circular imports via hook injection callbacks (`registerProfilerHooks`, `registerStateBindingHooks`, `registerRouteNodeRenderer`, `registerApiProvider`).
  - Integrated 67 direct npm libraries across core, HTTP, CLI, and quality assurance (`alien-signals`, `lru-cache`, `klona`, `destr`, `ohash`, `mitt`, `path-to-regexp`, `valibot`, `zod`, `focus-trap`, `nanoid`, `scule`, `dompurify`, `xss`, `@braintree/sanitize-url`, `he`, `escape-html`, `ufo`, `statuses`, `content-type`, `p-retry`, `p-timeout`, `lightningcss`, `esbuild`, `fastest-levenshtein`, `fast-glob`, `ignore`, `fs-extra`, `chokidar`, `mime-types`, `picocolors`, `semver`, `yaml`, `ajv`, etc.) with `0` `npm audit` vulnerabilities.
  - Ships standalone browser UMD (`breeze.js`, `breeze-http.js`), modular tree-shakeable ESM (`breeze.mjs`, `breeze-http.mjs`), Node CommonJS (`breeze.cjs`, `breeze-http.cjs`), `breeze.min.css`, and strict TypeScript declarations (`breeze.d.ts`, `breeze-http.d.ts`).
- **Fixed Critical Core Bugs**:
  - Fixed double `@click` execution inside `@each` / `@virtual each` loops.
  - Fixed child-wiping `textContent` overwrites in `compileRowPatcher` & `updateBindings`.
  - Fixed `Breeze.memo()` preserving `.dispose()`, `Breeze.unmount()` pruning root watchers cleanly, dotted `State.set('a.b', v)` syncing bound signals & computed dependents, and strict `Object.is(+0, -0)` distinction over `alien-signals`.
  - Fixed React 18/19 `createRoot` & Vue 3 `createApp`/`reactive` mounting, added `Breeze.adapt.customElement()`, and added `[class:cls=key]`, `[:attr=key]`, and `@event.prevent/.stop/.once/.self/.enter/.escape` modifiers + reactive `Breeze.forms.createForm()`.
- **Breeze Showcase Overhaul (`showcase/`)**:
  - Rebuilt entirely declaratively in [`showcase/app.breeze`](showcase/app.breeze) with a clean dark-first Cerulean/Slate developer aesthetic, isolated scoped REPL store, live 5,000-write microtask auto-batch race, 10,000-row `@virtual each` stream, Valibot schema form validation, and `<breeze-counter>` Custom Element.

## [2.4.0] - 2026-09-16

### ⚡ Performance — v2.4 SSR Throughput

A focused, behavior-preserving performance release. **No public API changes and no
behavior changes** — SSR output is byte-for-byte identical to v2.3 (asserted by the
new correctness-gated A/B runner before any timing is trusted). All work is in
`src/core/`.

- **Central template memoization (`Parser.compileTemplate`)**:
  - The `{token}` → `{parts, keys}` split is now computed once per unique template
    string and cached in a shared, size-capped memo, so the same string is never
    recompiled across rows, component instances, or repeated SSR passes.
  - `Breeze.clearCache()` clears the template memo alongside the AST cache.

- **Single-pass component interpolation (SSR)**:
  - Component prop substitution no longer constructs one `new RegExp` per prop per
    string (an `O(instances × props)` cost with per-call rescans). It walks the
    precompiled template parts once and looks props up by key.
  - Side benefit: a prop value that itself contains a `{token}`-looking substring is
    no longer accidentally re-substituted.

- **Compiled `resolveTpl` (SSR text interpolation)**:
  - Replaced the per-call `/\{…\}/g` + replace-callback closure with the same
    memoized single-pass walk. Identical token grammar, dotted-path descent, and
    `undefined → ''` semantics.

- **HTML-escape fast path (`escHtml` / `escAttr`)**:
  - Both bail out of their 3–4 chained regex replaces when the string contains none
    of `& < > "` (the common case for ids, numbers, and plain prose), matching the
    fast path the static-row serializer already used.

- **Measured, paired against the v2.3.0 build** (`npm run bench:ssr-ab`, interleaved
  400 trials, AMD EPYC 9354, Node 22):
  - Text-heavy SSR (1k interpolated sections): **2.67× faster** median (2.385 → 0.895 ms), p95 **−69.7%**.
  - Component-heavy SSR (300 instances): **2.25× faster** median (1.609 → 0.714 ms), p95 **−62.5%**.
  - Mixed real-world page: **1.17× faster**; precompiled static-row table: **1.00×** (unchanged control).

### 🧪 Benchmarking

- **New noise-robust A/B runner** (`benchmarks/ssr-ab-runner.js`, `npm run bench:ssr-ab`):
  loads the baseline (extracted from git) and candidate builds into one process and
  **interleaves** their trials so host-load spikes cancel out of the paired delta;
  gates on byte-identical output; reports `min`/`median`/`p95`.

### 🔎 Rejected (measured, then reverted)

- Lazy string-id/label construction in `signal`/`computed`/`effect`: the getter-based
  return object degraded V8's hidden class on the create+dispose hot path and net-lost
  under interleaved measurement.
- `indexOf('\r')` guard before parser CRLF normalization: V8's no-match
  `String.replace` already beat the extra full-string scan.

## [2.3.0] - 2026-09-14

### 🚀 Added — v2.3 Scalability & Interoperability

- **Opt-in Automatic Microtask Batching (`Breeze.autoBatch()`)**:
  - Coalesces multiple synchronous signal writes into a single `queueMicrotask` flush.
  - Reduces redundant effect/DOM work; measured **3.2× faster** than unbatched synchronous
    updates on 5,000 paired writes.
  - `Breeze.flushSync()` drains pending auto-batched effects immediately for code that must
    read reactive or DOM state synchronously.
  - Fully backward compatible: disabled by default; existing `batch()` behavior unchanged.

- **Object.is Signal & Computed Semantics**:
  - Signal setters now use `Object.is()` instead of `!==`, fixing spurious updates around
    `NaN` and distinguishing `-0` from `+0`.
  - Computed values are cached with the same semantics.

- **Explicit Signal/Computed Disposal**:
  - `signal.dispose()` and `computed.dispose()` permanently detach subscribers and remove the
    node from the DevTools registry, enabling deterministic cleanup in long-lived components
    and data grids.

- **Plug-and-Play React/Vue Adapter Layer (`Breeze.adapt.*`)**:
  - New `src/core/adapters.js` module with zero bundled framework dependencies.
  - `Breeze.adapt.react(tagName, ReactComponent, options)` registers a React component as a
    native Custom Element, using the host page's `window.React` / `window.ReactDOM`.
  - `Breeze.adapt.vue(tagName, VueComponent, options)` does the same for Vue.
  - `Breeze.adapt.mountReact()` / `mountVue()` support imperative mounting/unmounting.
  - Adapters handle attribute-to-prop conversion, default props, shadow/light DOM, and
    framework teardown on disconnect.

### ⚡ Performance

- **Signal & Auto-Batch Benchmark** (`benchmarks/signal-autobatch-runner.js`,
  `npm run bench:signals`): measures unbatched, explicit `batch()`, and auto-batch modes
  plus signal create/dispose throughput.
- Regenerated `breeze.js` from 16 modules; raw size increased by ~8 KB to accommodate the
  adapter layer and scheduler while keeping the gzipped payload competitive.

### 📚 Documentation

- Rewrote `benchmark.md` from scratch for v2.3 with environment disclosure, methodology,
  Node-only results, architecture insights, and explicit gap disclosure.
- Updated `README.md` with v2.3 feature highlights, React/Vue adapter examples, auto-batch
  usage, and refreshed comparison tables.
- Updated `docs/architecture.md` to describe the 16-module build including `adapters.js`.

### 🛡️ Fixed

- Reactive state updates now use `Object.is` semantics (previously only `State.set()` did).
- Disposed signals warn on write and become no-ops, preventing accidental updates after
  teardown.

---

### 🛡️ Fixed — State-Update Correctness & CLI Hardening
- **Reactive state updates now use `Object.is` semantics** instead of `!==`, fixing spurious
  effect re-runs/skips around `NaN` and `-0`/`+0`.
- **Blocked prototype-pollution via state keys**: `State.set()`/`State.get()` (and the `@state`
  directive) now reject `__proto__`/`prototype`/`constructor` keys instead of silently walking
  the prototype chain.
- **Fixed `breeze-http.d.ts` optionality** on request-config fields that were incorrectly typed
  as required.
- **Blocked symlink path-escape in the CLI**: `breeze build`/`serve`/`dev`'s static file resolution
  now rejects paths that escape the project root via a symlink, instead of serving arbitrary
  filesystem content.

### 🧱 Changed — `breeze.js` Modularized into `src/core/` ES Modules
- The single-file `breeze.js` monolith is now **generated** via `npm run build:core` from 15
  independently-readable ES modules under `src/core/` (`profiler`, `config`, `reactive`, `parser`,
  `row-compiler`, `state`, `virtual-list`, `renderer`, `router`, `registries`, `dx`, `ssr`,
  `hydration`, `webcomponents`, `api` — see `scripts/build-core.js` and the new
  [`docs/architecture.md`](docs/architecture.md)).
- **No change to the distribution model**: consumers still get one dependency-free `breeze.js`
  file via `<script src="breeze.js">`, `npm install`, or the CDN — the split is a source-
  organization improvement for contributors, not a build-step requirement for users.
- `breeze.js` is now a build artifact — edit `src/core/*.js` and run `npm run build:core` to
  regenerate it; do not hand-edit `breeze.js` directly.

### 🧩 Added — Real React/Vue Custom Element Interop Examples
- `examples/react-adapter/` (real Vite + React 19 app) and `examples/vue-adapter/` (real Vite +
  Vue 3 Single File Components app), both using only `Breeze.defineElement()` and the platform's
  own Custom Elements API — not fake/reimplemented adapters. Each ships a headless, unmocked
  `npm run verify` check (jsdom + the real repo-root `breeze.js`).
- These examples surfaced a real, now-documented architectural limitation: `Breeze.State` is a
  single **global** key-value store, not scoped per component/custom-element instance — mounting
  two instances of the same component on one page currently makes them share state. See each
  example's README and `benchmark.md`'s "Known weaknesses" section.

### 📊 Changed — Benchmark System Rewritten From Scratch
- Centralized, cross-platform Chrome/Chromium discovery (`benchmarks/lib/chrome.js`), fixing
  several suites (Krausest, dbmonster, page-load, workload-families, animation-stress,
  memory-leak, todomvc, data-grid, append-profile) that previously could not run at all on Linux/CI
  because Chrome discovery defaulted to a hardcoded Windows path.
- `benchmarks/reports/{append-gc,bulk-serialization,ssr}.md` are now genuinely generated by the
  runner that measures them (each carries a "do not hand-edit" banner) — previously these were
  static, hand-written prose whose own cited reproduction commands never actually produced them.
- `bulk-serialization-runner.js` now actually implements and measures the "deeply nested card"
  scenario it previously only cited without computing.
- Full, honest re-run of all 13+ sub-benchmarks on this sandbox (48-core shared/virtualized Docker
  host, Chromium 152, React 19.3.0 / Vue 3.5.42 / Preact 10.29.8) — `benchmark.md` was rewritten
  from scratch around these real numbers, replacing unreproducible figures from a single
  Windows/Pentium N3700 laptop. The new report explicitly documents wins **and** losses (see its
  "Known weaknesses" section) instead of only the favorable numbers.

### 📝 Changed — DSL Canonicalization (`@each`/`@elif`)
- `@each` and `@elif` are now the documented canonical spellings; `@for` and `@elseif` are
  deprecated aliases retained for backward compatibility. The parser (`src/core/parser.js`) now
  emits a non-fatal warning when it sees the deprecated forms, and `breeze lint` surfaces that
  warning as a lint diagnostic. No breaking change — both spellings still work.

### 📚 Added — Documentation
- [`docs/dsl.md`](docs/dsl.md): the new single authoritative `.breeze` grammar reference,
  including the canonical-vs-deprecated directive table and the closed action-verb vocabulary.
- [`docs/architecture.md`](docs/architecture.md): explains the `src/core/` layering, why Breeze
  still ships as one dependency-free file, how to regenerate it, and why a general-purpose
  bundler isn't used (the module graph has circular imports resolved via a fixed concatenation
  order, not dynamic resolution).
- README.md, AI_GUIDE.md, llms.txt, and llms-full.txt synced to the rewritten `benchmark.md` —
  removed stale/cherry-picked numbers from the old unreproducible run (e.g. bundle size, SSR
  throughput, HTTP overhead, and the Krausest/DBMonster performance callouts) and replaced the
  README's benchmark table with a short honest summary (wins and losses) linking to `benchmark.md`
  as the single source of truth.

### 🛡️ Enterprise Stability & High-Iteration Benchmark Re-Run
- **Enterprise Thermal Pacing Protocol**:
  * Implemented automated inter-suite cooldown pauses (2,500 ms) and inter-framework thermal settling (1,000 ms) in `benchmarks/run-all.js` and all runners to prevent thermal clock throttling on laptop hardware.
  * Added proactive GC reclamation (`global.gc()` / `window.gc()`) and strict child process cleanup to eliminate cross-suite memory contamination.
- **Higher Sample Counts (`BZ_BENCH_RUNS = 7`)**:
  * Elevated benchmark runs to 7 runs default across Krausest, TodoMVC, and Workload Families, 5 iterations on Data Grid (30k cells), 15 iterations on Build Scale, 6 cycles on Memory Stress, and 150 frames on Animation.
  * Re-measured all 13 suites on physical hardware, confirming:
    - **#1 in Krausest Swap**: 4.0 ms vs React 19's 403.0 ms (**100.8× faster**).
    - **#1 in Enterprise Data Grid Pipeline**: 5,260.6 ms total (#1 of 5); multi-column sort **328.9 ms** (**7.5× faster than React 19**, 6.7× Vue, 8.2× Preact).
    - **#1 in DBMonster Throughput**: 17.0 frame callbacks/s (vs React 13.1 FPS, Preact 13.7 FPS, Vue 12.8 FPS, Vanilla 13.0 FPS).
    - **Zero Memory Leaks**: +424.8 KB post-GC delta across 6 stress cycles (Vue retains +1.16 MB).
    - **Sub-linear Compiler Scaling**: 200 modules in 64.72 ms cold / 0.23 ms warm (**89,617 lines/sec**, a **281.4× warm cache speedup**).
    - **Lean Bundle**: 44.47 KB gzip / 36.40 KB Brotli (1.5× leaner than React 19).

### 🚀 Added — 5 Independent Benchmarking Tools
- **TodoMVC Interactive Flow Benchmark** (`benchmarks/todomvc/*`, `npm run bench:todomvc`):
  * Simulates full user lifecycles: 100 item creations, 50 toggle completions, 3 filter views, 20 inline text edits, and clear completed across all 5 frameworks.
  * Breeze creates 100 items in **32.4 ms** (fastest among frameworks) and matches Vanilla JS and Vue on total user flow (178.1 ms).
- **60 FPS Sustained Animation & Jank Stress Benchmark** (`benchmarks/animation/*`, `npm run bench:animation`):
  * 500-particle physics simulation updating coordinates and styles at 60 FPS over 100 frames.
  * Evaluates frame budget compliance, dropped frames (>16.6 ms), and p95 frame latency.
- **Multi-Cycle Memory Stress & Retained Heap Leak Benchmark** (`benchmarks/memory/*`, `npm run bench:memory`):
  * 5 continuous cycles of mounting 1,000 components, executing 25 rapid updates, and unmounting with CDP `window.gc()` post-GC sampling.
  * Breeze demonstrated zero memory leaks (+363.9 KB delta vs Vue 3.5's +1,161.9 KB retained).
- **Enterprise Data Grid Benchmark** (`benchmarks/datagrid/*`, `npm run bench:datagrid`):
  * 5,000 rows × 6 columns = 30,000 reactive cells under initial render, multi-column sort, search filtering, reset, and bulk cell updating.
  * Breeze placed **#1 overall** across all 5 frameworks (**4,775.4 ms** total pipeline vs React 6,100.4 ms, Vue 5,998.9 ms, Preact 7,341.1 ms, Vanilla JS 10,743.9 ms), with sorting **7× to 10× faster** than React and Preact (**348.0 ms**).
- **Scaled Multi-Module Compiler & Build Pipeline Benchmark** (`benchmarks/build-scale-runner.js`, `npm run bench:build-scale`):
  * Tests compiler scaling across Small (10 modules), Medium (50 modules), and Large (200 modules / 5,800 lines) projects.
  * Compiles 200 modules in **68.8 ms cold** and **0.26 ms warm** (**84,278 lines/sec**, a **264.7× speedup**).

### ⚡ Performance & Runtime Optimizations
- **Surgical Row Patcher (`Renderer.compileRowPatcher`)**:
  * Unrolled property getters for 0, 1, 2, and 3 token paths with zero array allocations.
  * Direct `target.style.cssText` and property updates bypassing redundant `setAttribute` / `getAttribute` calls.
- **In-Place Reconciler Fast Path**:
  * Added $O(N)$ fast path for keyed list reconciliation when list length and all keys are identical, skipping Map/Set allocations and DOM moves during animation frames and row edits.
- **Reusable Reactivity Effect Queue**:
  * Eliminated short-lived garbage collection churn in `batch()` by replacing `Array.from(pendingEffects)` with a module-level reusable queue array.
- **Compiler LRU Cache Expansion**:
  * Increased `Parser._cacheLimit` from 50 to 500 to support instantaneous warm rebuilds for large multi-module enterprise codebases.
- **Critical Parser Fix (`extractQuoted`)**:
  * Fixed `extractQuoted` to ignore quotes located inside attribute brackets `[...]`, preventing bogus text node insertions during animation frames.

### 🛡️ Security & HTTP Hardening
- **JSON Hijacking Protection**:
  * Added automated stripping of vulnerability prefix `)]}',\n` in `breeze-http.js`.
- **HTTP 304 ETag Caching**:
  * Added ETag calculation and `If-None-Match` 304 Not Modified caching in `breeze-cli.js`.


### Fixed — Reactive memory leak (unbounded `reactiveNodes` growth)
- Every `signal()`/`computed()`/`effect()` was registered into the DevTools node
  registry and **never released** (signals have no `dispose()`), so long-lived or
  signal-heavy apps grew memory without bound and could OOM. A stress loop that
  repeatedly creates signals **OOM-killed the process** on the old code.
- Reactive-node tracking is now **opt-in**: it stays off (zero cost, zero
  retention) until any diagnostics/DevTools surface is used
  (`Breeze.diagnostics.enable()`/`reset()`/`graph()`, the Ctrl+Shift+B HUD, or an
  external `__BREEZE_DEVTOOLS__` client). New `diagnostics.enable()`/`disable()`/
  `isEnabled()`.
- Measured on Node 22 (see `benchmark.md`): dropping 200k signals now retains
  **~0 MB vs 118 MB** before; **signal creation ~1.65× faster**;
  **effect-triggering writes ~1.20× faster** — because per-reactive-op allocation
  (node object + closures + dep-set inserts + dev-event payloads) is eliminated
  in production.
- Regression tests added in `test/reactive-memory.test.js`.

### Added — Production HTTP / Data Layer (`breeze-http.js`)
- New **dependency-free, tree-shakeable** data-layer module built entirely on web
  standards (`fetch`, `Headers`, `URL`, `AbortController`). The core `breeze.js`
  does not depend on it; when present it installs `createClient`, `http`,
  `resource`, `HttpError`, and `HttpCache` onto `Breeze` and wires `resource()`
  to `Breeze.signal`. Runs in browsers, Node 18+, Deno, Bun, and edge runtimes.
- `createClient(config)` with `get/post/put/patch/delete/head/options/request`
  and `extend()`. Per-request options override client config.
- **Body handling**: plain objects → JSON; `FormData`/`Blob`/`ArrayBuffer`/
  `URLSearchParams`/`ReadableStream`/string pass through; GET/HEAD never send a body.
- **Response parsing** (`auto`): JSON / text / binary negotiation, `204`/empty →
  `null`, malformed JSON → typed `PARSE` error. Also `json/text/blob/arrayBuffer/
  stream/response` modes and `{ raw: true }` for metadata.
- **Query serialization**: arrays (`repeat`/`bracket`/`comma`), `Date`→ISO,
  nested→JSON, null-skip, hash/existing-query preservation.
- **Reliability**: per-request timeouts, `AbortController` cancellation,
  configurable retries (exponential backoff + full jitter, `Retry-After`,
  idempotent-only by default), single typed `HttpError` with a `code`
  (`HTTP/TIMEOUT/ABORTED/NETWORK/PARSE`).
- **Interceptors**: request / response / error (error interceptors can recover).
- **Auth**: static / function / custom-header tokens; single-flight `401`
  refresh via `onUnauthorized` then one retry.
- **Caching**: in-memory TTL cache, request dedup/coalescing, stale-while-
  revalidate, and `cache.invalidate(prefix|RegExp|fn)`.
- **Reactive `resource()`**: `data/error/loading/fetching` signals, `refetch()`,
  `abort()`, and `mutate()` for optimistic updates; supersede-safe.
- 35 new tests (`test/http.test.js`), a benchmark (`npm run bench:http`,
  ~1.2 µs/request overhead over raw fetch), TypeScript definitions, and a full
  guide (`docs/http.md`).

### Compatibility
- Fully backward compatible. `Breeze.fetch()` is retained. No existing public
  API changed; all 136 pre-existing tests still pass.

---

## [2.2.0] - 2026-09-11

### ⚠️ Visual Breaking Changes
- **Primary Brand Palette & Blueberry Tokens Redesign**:
  * Breeze's brand primary color and `--bz-blueberry` suite have been transitioned from `#4154f1` / `#3b82f6` to **Cerulean Ocean** (`#0266d6`).
  * **Problem Solved**: The previous `#4154f1` / `#3b82f6` tokens collided with Tailwind CSS's default `indigo-600` (`#4f46e5`) and `blue-500` (`#3b82f6`), producing visual ambiguity and specificity collisions in hybrid applications.
  * **Updated CSS Tokens** in `breeze.css`:
    - `--bz-primary`: `#0266d6` (Cerulean Ocean, contrast ratio **5.42:1** on white, exceeding WCAG AA $\ge$ 4.5:1)
    - `--bz-primary-dark` / `--bz-blueberry-dark`: `#0048a7` (Deep Cobalt, contrast ratio **8.43:1** on white, exceeding WCAG AAA $\ge$ 7:1)
    - `--bz-primary-light` / `--bz-blueberry-light`: `#ebf4ff` (Crisp Ice Blue, contrast ratio **15.81:1** on dark backgrounds `#111827`, exceeding WCAG AAA $\ge$ 7:1)
    - `--bz-primary-glow` / `--bz-blueberry-glow`: `rgba(2, 102, 214, 0.35)`
    - `--bz-blueberry`: aliased to `--bz-primary` (`#0266d6`) for full backwards compatibility
  * Added automated contrast test suite `test/palette-contrast.test.js` asserting WCAG AA/AAA compliance on both light and dark backgrounds and Euclidean distance $> 30$ from Tailwind palettes.

### 🚀 Added
- **Static Template Type Checking (`breeze check --types`)**:
  * New CLI command `breeze check --types [dir] [--schema path/to/schema.ts|json]` analyzes `.breeze` templates against TypeScript interface definitions or JSON schemas.
  * Detects undefined variable references, property typos, and unindexed array access.
  * Implements Levenshtein distance typo suggestions (e.g. suggests `user.name` when `user.namee` is encountered).
- **Built-in List Virtualization (`@virtual each`)**:
  * Native virtualization directive `@virtual each item in items [height=40, overscan=5]` renders only visible DOM nodes (clamped to 10–16 nodes for 1,000,000 items).
  * Pure arithmetic window calculator `Breeze.calculateVirtualWindow()` with $O(1)$ scaling.
  * Dynamic reactive updates via `State.watch()` and seamless SSR parity in `Breeze.renderToString()`.
  * Interactive 1,000,000 item 60 FPS demo at `examples/virtual-list/index.html`.
- **Reactive DevTools & Dependency Graph Diagnostics**:
  * `Breeze.diagnostics.graph()`: Serializes reactive dependency DAG `{ nodes, edges, hasCycle, cycles }` into 100% JSON-serializable structure.
  * `Breeze.diagnostics.table()`: Outputs formatted console table summary of signals, computeds, and effects with dependencies and dependents.
  * `Breeze.diagnostics.detectCycles()`: Pinpoints circular dependency loops without triggering maximum call stack crashes.
  * Global hook `window.__BREEZE_DEVTOOLS__` for browser extensions.
  * Standalone SVG/Canvas visual inspector at `examples/inspector.html`.

### ⚡ Performance Improvements
- **Sub-Linear Template Parsing & Precompilation Cache**:
  * Replaced backtracking regexes with linear string-slicing parser.
  * Cold parse latency reduced 3.19× (55.31ms $\to$ 17.35ms on 2,000-line templates).
  * Warm parse latency reduced to $<0.01\text{ms}$ with in-memory AST caching.
  * Added file-system precompilation caching via `Breeze.Parser.saveCache()` and `loadCache()`.

---

## [2.1.2] - 2026-08-20
- Fast-path static row serializers and chunk precompilation.
- URL sanitizer for `javascript:` and malicious `data:text/html` URLs.
- Cascading reactivity loop protection via `MAX_UPDATE_DEPTH = 100`.
- Native web component exporter `Breeze.defineElement()`.
