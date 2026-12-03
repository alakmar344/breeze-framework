# Architecture — Acyclic ESM DAG & Dual Distribution (v2.5.0)

In v2.5.0, Breeze refactored `src/core/` and `src/http/` into a strictly **acyclic ES Module DAG** bundled via `esbuild`, eliminating the circular-dependency hazards of earlier string concatenation while shipping dual ESM, CJS, and standalone browser distributions.

Never hand-edit generated bundles (`breeze.js`, `breeze.mjs`, `breeze.cjs`, `breeze-http.js`, `breeze-http.mjs`, `breeze-http.cjs`, `breeze.min.css`). Edit source modules under `src/core/` or `src/http/`, then run:

```bash
npm run build:core
```

## 1. Core Module Graph (`src/core/`)

Modules form a strict bottom-up directed acyclic graph (enforced by static ES module imports and hook registration callbacks where upper layers wire into lower layers at startup):

| Layer | Module | Role & Vetted Libraries |
| :---: | :--- | :--- |
| 1 | [`src/core/config.js`](../src/core/config.js) | Security boundary, tag/attr/key guards, entity-safe `sanitizeUrl`, `sanitizeHtml`, `setSafeHTML` (`dompurify`, `xss`, `@braintree/sanitize-url`, `he`, `escape-html`, `ufo`) |
| 2 | [`src/core/registries.js`](../src/core/registries.js) | Event bus (`mitt`), plugin/component/lifecycle registries, lazy API provider callback |
| 3 | [`src/core/profiler.js`](../src/core/profiler.js) | Render/DOM/signal profiler and XSS-safe DevTools HUD using `document.createElement` |
| 4 | [`src/core/reactive.js`](../src/core/reactive.js) | Push-pull reactivity powered by `alien-signals`, strict `Object.is` (`-0`/`NaN`), `MAX_UPDATE_DEPTH = 100` loop guard, `lisKeepSet`, opt-in DevTools tracking |
| 5 | [`src/core/state.js`](../src/core/state.js) | Reactive `createStore()` & global `State` (`klona`, `destr`), dotted path signal & computed synchronization |
| 6 | [`src/core/parser.js`](../src/core/parser.js) | `.breeze` DSL tokenizer & AST compiler with `lru-cache`, `ohash`, `destr`, quote-aware `#id`, single-line `@theme { ... }` blocks, and tag safety |
| 7 | [`src/core/dx.js`](../src/core/dx.js) | `Context`, `Refs`, `Scheduler`, `I18n`, `Forms` (`valibot` + duck-typed `zod` + `createForm`), `A11y` (`focus-trap`), `Directives`, `suspense`, `portal`, `errorBoundary` |
| 8 | [`src/core/row-compiler.js`](../src/core/row-compiler.js) | Shared static row detector, `lru-cache` template precompiler, `readSafeProp` |
| 9 | [`src/core/virtual-list.js`](../src/core/virtual-list.js) | `calculateVirtualWindow()` — O(1) constant-time viewport slicing |
| 10 | [`src/core/router.js`](../src/core/router.js) | Hash & History routing powered by `path-to-regexp`, `lru-cache`, `ufo`, `aria-current` syncing, async guards, and safe HTML sanitization |
| 11 | [`src/core/renderer.js`](../src/core/renderer.js) | Keyed LIS DOM reconciler, virtual scrolling, surgical row patcher, child-preserving text updates, `[class:cls=key]`, `[:attr=key]`, `@event` modifiers, `cleanupRoot()` |
| 12 | [`src/core/ssr.js`](../src/core/ssr.js) | Zero-DOM string renderer with modifier split caching, attribute escaping, and dynamic binding parity |
| 13 | [`src/core/hydration.js`](../src/core/hydration.js) | Non-destructive DOM hydration registering watcher/listener handles on `root._bzCleanups` |
| 14 | [`src/core/webcomponents.js`](../src/core/webcomponents.js) | Portable `defineElement()` with `nanoid`, `destr`, `ElementInternals`, `connectedMoveCallback`, and explicit `.dispose()` |
| 15 | [`src/core/adapters.js`](../src/core/adapters.js) | React 18/19 (`createRoot`), Vue 3 (`createApp`/`reactive`), and `Adapters.customElement` (`scule`) bridges |
| 16 | [`src/core/api.js`](../src/core/api.js) | Public `BreezeAPI` & `devtoolsHook` assembly |
| 17 | [`src/core/index.js`](../src/core/index.js) | Public ESM barrel exporting `Breeze` (default & named) plus individual primitives (`signal`, `computed`, `effect`, `createStore`, etc.) |

## 2. HTTP Layer (`src/http/`)

[`src/http/index.js`](../src/http/index.js) implements `createClient`, `http`, `HttpCache`, `HttpError`, `makeResource`, and URL helpers using `ufo`, `lru-cache`, `destr`, `statuses`, `content-type`, `p-retry`, and `p-timeout`.

## 3. Distribution Formats (`scripts/build-core.js`)

Running `node scripts/build-core.js` outputs:
- **Browser / Standalone IIFE + CJS compat**: `breeze.js` and `breeze-http.js` (bundles core deps; uses a lightweight entity decoder shim `src/core/shims/he-light.js` for compact browser distribution).
- **Modular ESM (`import`)**: `breeze.mjs` and `breeze-http.mjs` (npm packages stay external for bundler deduplication and tree-shaking).
- **Node CommonJS (`require`)**: `breeze.cjs` and `breeze-http.cjs` (opportunistically installs `breeze-http.cjs` onto `Breeze`).
- **Stylesheet**: `breeze.css` verified & minified to `breeze.min.css` via `lightningcss`.
