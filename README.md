# 🌊 Breeze Framework — Declarative Web Runtime (v2.5.0)

[![Version](https://img.shields.io/badge/version-2.5.0-0284c7?style=flat-square)](package.json)
[![License](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](LICENSE)
[![Security](https://img.shields.io/badge/npm_audit-0_vulnerabilities-22c55e?style=flat-square)](docs/security.md)
[![ESM Size](https://img.shields.io/badge/ESM_size-46.78KB_gzip-0284c7?style=flat-square)](breeze.mjs)
[![Tests](https://img.shields.io/badge/tests-218_passing-22c55e?style=flat-square)](test/)

> Security-hardened declarative `.breeze` web framework shipping modular ESM, Node CommonJS, standalone browser UMD, strict TypeScript types, and React 18/19 / Vue 3 / Web Component interop.

---

## ✨ What's New in v2.5.0

- 🛡️ **Security-Hardened by Vetted Libraries** — `dompurify`, `xss`, `@braintree/sanitize-url`, `he`, `escape-html`, `destr`, and `ufo` neutralize entity-encoded `&#106;avascript:` / `java&#x09;script:` / `&colon;` URLs, inline `on*=` attributes, `srcdoc`, XSSI prefixes, and `__proto__` prototype pollution (`0` `npm audit` vulnerabilities across 67 direct packages). See [docs/security.md](docs/security.md).
- 📦 **Dual Format & Wide Ecosystem Availability** — Ships tree-shakeable **ESM** (`breeze.mjs` — **46.78 KB gzip**, lighter than Vue 3 `59.73 KB` & React 19 `66.47 KB`), **CommonJS** (`breeze.cjs`), standalone **Browser UMD** (`breeze.js`), companion HTTP layer (`breeze-http.mjs/.cjs/.js`), minified CSS (`breeze.min.css`), and verified `breeze.d.ts` + `breeze-http.d.ts` (`tsc --noEmit` clean).
- ⚡ **Acyclic ESM Core & `alien-signals` Reactivity** — Zero circular imports under `src/core/`, strict `Object.is` (`-0` / `NaN`) signal fidelity, `MAX_UPDATE_DEPTH = 100` infinite-loop guard, `.dispose()` cleanup, microtask `autoBatch(true)` (**3.54× faster** on 5,000 paired writes), and deterministic `unmount()` watcher pruning.
- 🧩 **Universal Component & Framework Interop** — Plug-and-play bridges for **React 18/19 (`createRoot`)**, **Vue 3 (`createApp` + `reactive`)**, and **W3C Custom Elements** (`Breeze.adapt.customElement()` / `Breeze.defineElement()` with `connectedMoveCallback`, `ElementInternals`, and isolated scoped stores).
- 🎯 **Upgraded DSL, Forms & Router** — `[class:cls=key]` conditional classes, `[:attr=key]` dynamic attributes, chained event modifiers (`@click.prevent`, `@keydown.enter`, `.stop`, `.once`, `.self`, `.escape`), single-line `@theme { ... }` blocks, `Forms.createForm()` with **Valibot** & **Zod** schema support, and `path-to-regexp` + `ufo` routing with `aria-current` syncing.
- 🔧 **Production CLI Pipeline** — Powered by `lightningcss`, `esbuild`, structural TypeScript AST schema analysis, `Ajv`, `yaml`, `fastest-levenshtein`, `fast-glob`, `ignore`, `chokidar`, `mime-types`, `picocolors`, and `semver`, plus security response headers in `dev` and `serve`.
- 🎨 **Developer Showcase (`showcase/`)** — Rebuilt declaratively inside [`showcase/app.breeze`](showcase/app.breeze) with dark/light `color-scheme` support, accessible landmarks/navigation, an isolated scoped-store `.breeze` REPL studio, live 5,000-write auto-batch race, 10,000-row `@virtual each` stream, and `<breeze-counter>` custom element.

> **Empirical Standings (v2.5.0, Dec 2026)**: Measured on Intel Pentium N3700 @ 1.60GHz, Windows 11 (`Node v24.20.0`), Headless Edge/Chromium (`Edg/158.0.4370.45`), React `19.3.0` / Vue `3.5.42` / Preact `10.29.8` with thermal pacing and discarded warmups. Breeze ranks **#1 in DBMonster throughput (22.3 FPS)**, **#1 in Wide Flat Trees (66.2 ms)**, **#1 in Deep Trees (55.8 ms)**, **#1 in 5,000-row Data Grid render (255.6 ms) and 1,000-cell update (281.3 ms — 7.9x faster than Vanilla)**, **#1 in Krausest 10th-row update (44.3 ms)**, **7.1x faster on row swap (44.1 ms vs React 312.6 ms)**, and **3.54x faster with `autoBatch(true)`**. Full methodology and raw logs in [benchmark.md](benchmark.md).

---

## ⚡ Quick Start

### Option A — One Command (fastest)

```bash
npx breeze-framework init my-app
cd my-app
npm run dev
```

The CLI scaffolds a complete, ready-to-run project with all necessary files and copies the runtime. Open <http://localhost:3000> in your browser — edit `app.breeze` and the page reloads live.

### Option B — Modular ESM / Vite / Node (Tree-Shakeable)

```js
import { Breeze, signal, computed, effect, Forms } from 'breeze-framework';
import { createClient } from 'breeze-framework/http';
import 'breeze-framework/css';

const count = signal(1);
const doubled = computed(() => count.value * 2);
effect(() => console.log('x2 =', doubled.value));

const api = createClient({ baseURL: 'https://api.example.com', retry: 2, timeout: 8000 });
```

### Option C — CommonJS (Node SSR / Scripting)

```js
const { Breeze, renderToString } = require('breeze-framework');

const html = renderToString('@section #hero\n  h1 "Hello {name}"', { name: 'World' });
```

### Option D — Zero-Build Browser CDN

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My App</title>
  <link rel="stylesheet" href="https://unpkg.com/breeze-framework/breeze.css">
</head>
<body>
  <div id="app"></div>
  <script src="https://unpkg.com/breeze-framework/breeze.js"></script>
  <script src="https://unpkg.com/breeze-framework/breeze-http.js"></script>
  <script>Breeze.init('app.breeze', '#app');</script>
</body>
</html>
```

Then write your `app.breeze`:

```
@app "My App"

@theme {
  primary: #6366f1
  bg: #ffffff
  text: #1f2937
}

@nav [sticky]
  link "Home" -> #home
  link "About" -> #about

@section #home [hero, center, pad-xl]
  h1 "Hello, World!"
  p "My first Breeze app."
  button "Learn More" [primary, @click -> navigate(#about)]

@section #about [pad-lg, light]
  h2 "About"
  p "Built with the Breeze Framework."

@footer [dark]
  p "© 2026 My App"
```

---

## 📖 Syntax Reference

### App Declaration

```
@app "My Application Title"
```

Sets the page `<title>`.

---

### Theme

```
@theme {
  primary:   #6366f1
  secondary: #8b5cf6
  accent:    #f59e0b
  bg:        #ffffff
  text:      #1f2937
  radius:    8px
  font:      "Inter, sans-serif"
}
```

Maps to CSS custom properties (`--bz-primary`, `--bz-bg`, etc.) on `:root`.

---

### State

```
@state count = 0
@state username = "Alice"
@state isOpen = false
```

Creates reactive state entries. Reference them in text with `{count}`.

---

### Navigation

```
@nav [sticky]
  link "Home"    -> #home
  link "About"   -> #about
  link "Contact" -> #contact
```

Renders `<nav class="bz-nav bz-sticky">`. Child `link` items become `<a class="bz-nav-link">` with smooth-scroll navigation and active-state tracking.

---

### Sections

```
@section #hero [hero, center, pad-xl]
  h1 "Welcome"
  p "Subtitle text"
```

| Modifier | Effect |
|---|---|
| `hero` | Full-height hero with gradient background |
| `center` | Flex-column, centre-aligned children |
| `pad-sm/md/lg/xl` | Vertical padding |
| `grid-2/3/4` | CSS Grid layout |
| `dark` | Dark background variant |
| `light` | Light (off-white) background |
| `fade-in` | Entrance animation |

---

### Elements

Any HTML tag works as a Breeze element:

```
h1 "Page Title"
h2 "Section Heading"
p  "Body text with {state} bindings"
div [flex, gap-md]
  span "item one"
  span "item two"
```

---

### Buttons

```
button "Click Me" [primary]
button "Cancel"   [outline]
button "Delete"   [danger, @click -> emit(deleteItem)]
```

| Variant | Class applied |
|---|---|
| `primary` | `bz-primary` — indigo |
| `secondary` | `bz-secondary` — purple |
| `accent` | `bz-accent` — amber |
| `success` | `bz-success` — green |
| `warning` | `bz-warning` — yellow |
| `danger` | `bz-danger` — red |
| `outline` | Transparent with border |
| `ghost` | Text only |

---

### Cards

```
card [shadow, hover-lift]
  h3 "Card Title"
  p "Card description text."
```

---

### Reactive Bindings

```
@state score = 42

p "Your score is: {score}"
```

When `score` changes (via `Breeze.setState('score', 99)` or an action), every bound element updates automatically.

---

### Event Actions (Modifiers)

Attach actions with `@eventname -> action(args)` inside `[...]`:

```
button "+" [primary, @click -> increment(count)]
button "-" [secondary, @click -> decrement(count)]
button "Reset" [accent, @click -> setState(count, 0)]
button "Go" [primary, @click -> navigate(#about)]
button "Ping" [ghost, @click -> emit(ping)]
```

| Action | Description |
|---|---|
| `navigate(#id)` | Smooth-scroll and push hash route |
| `setState(key, val)` | Set a state value |
| `increment(key)` | Numeric `+1` |
| `decrement(key)` | Numeric `-1` |
| `toggle(key)` | Boolean flip |
| `emit(eventName)` | Fire on the global event bus |

---

### Forms & Inputs

```
form
  input    [type=text,  placeholder="Your name"]
  input    [type=email, placeholder="Email"]
  textarea [placeholder="Message…"]
  button   "Submit" [primary]
```

HTML attributes are set via `key=value` modifiers.

---

### Attribute Modifiers

Any unknown `key=value` modifier is applied as an HTML attribute:

```
img [src="/logo.png", alt="Logo", width=120]
a   [href="https://example.com", target=_blank]
```

---

### Animations

Apply entrance animations as modifiers:

```
h1 "Title" [fade-in]
p  "Subtitle" [slide-up]
card [zoom-in, hover-lift]
```

| Class | Keyframe |
|---|---|
| `fade-in` | Opacity 0→1 |
| `slide-up` | Translates up + fade |
| `slide-left` | Slides from right |
| `slide-right` | Slides from left |
| `zoom-in` | Scale 0.9→1 + fade |
| `bounce` | Bounce effect |
| `pulse` | Repeating pulse |

---

### Dot-Class & ID Shorthand Syntax

Breeze supports standard CSS selector shorthand on tags:

```
button.btn.primary#submit-btn "Submit Form"
td.col-md-1 "{row.id}"
a.lbl "{row.label}"
card.card-glass.shadow
```

- Any class matching a Breeze token (e.g. `primary`, `card-glass`, `shadow`) resolves to its framework token (`bz-primary`, etc.).
- Any custom or external class (e.g. `col-md-1`, `lbl`, `btn-default`) is preserved verbatim without unwanted prefixes.

---

### Easy Adoption: Native Web Components

Adopt Breeze progressively into existing React, Vue, Angular, or legacy HTML projects without build pipelines:

```js
// Define standard Web Component
Breeze.defineElement('breeze-counter', `
@state count = 0
div.card-glass.shadow
  span.badge-blueberry "Web Component"
  h3 "Count: {count}"
  button.btn-blueberry.btn-glow "+1" [@click -> count++]
`, { observedAttributes: ['count'] });
```

Use it directly in standard HTML, JSX, or Vue templates:

```html
<breeze-counter count="10"></breeze-counter>
```

Real, verified interop examples (not fake/reimplemented adapters — real Vite apps using only
`Breeze.defineElement()` and the platform's own Custom Elements API): [`examples/react-adapter/`](examples/react-adapter/)
(Vite + React 19) and [`examples/vue-adapter/`](examples/vue-adapter/) (Vite + Vue 3 Single File
Components). Both include a headless, unmocked `npm run verify` check.

**Known limitation**: `Breeze.State` is a single global key-value store — it is **not** scoped per
component/custom-element instance. Mounting two instances of the same component (e.g. two
`<breeze-counter>` elements) on one page currently makes them share the exact same state keys.
This was surfaced while building the examples above; see either example's README for the full
explanation and a documented workaround.

---

### React / Vue Adapter Layer (v2.3)

Breeze v2.3 includes a zero-bundled-dependency adapter surface for React and Vue:

```js
// Register a React component as a custom element
Breeze.adapt.react('react-counter', ReactCounter, { props: ['count'] });

// Register a Vue component as a custom element
Breeze.adapt.vue('vue-badge', VueBadge, { props: ['label'] });
```

The host page must load React/ReactDOM or Vue globally. Breeze does **not** bundle them.
Once registered, the elements work anywhere: Breeze `.breeze` templates, React JSX, Vue SFCs,
or standard HTML. Props are forwarded from attributes, and the framework component is properly
unmounted when the element disconnects.

For imperative mounting (e.g. inside a vanilla JS app):

```js
const control = Breeze.adapt.mountReact(ReactCounter, hostElement, { count: 5 });
control.update({ count: 6 });
control.unmount();
```

---

### Automatic Microtask Batching (v2.3)

Enable `Breeze.autoBatch()` to coalesce multiple synchronous signal writes into a single
microtask flush. This is ideal for handlers that update several related state keys at once:

```js
Breeze.autoBatch(true);

Breeze.setState('x', 1);
Breeze.setState('y', 2);
Breeze.setState('z', 3);
// All three updates flush in one microtask, triggering dependent effects once.

// Force synchronous draining when you need to read DOM state immediately:
Breeze.flushSync();
```

See [benchmark.md](benchmark.md) for measured gains.

---

### Blueberry Blue Design System & Modern UI Suite

Breeze v2.1 introduces the **Blueberry Blue** aesthetic palette alongside modern UI component primitives:

| Component | Class | Description |
|---|---|---|
| Glassmorphic Card | `.bz-card-glass` | Elevated card with 16px backdrop blur, subtle luminous border, and shadow |
| Toggle Switch | `.bz-switch` | Accessible checkbox toggle switch bound to state |
| Pill Badge | `.bz-badge-blueberry` | Pill-shaped status badge with blueberry border and light tint |
| Glowing Button | `.bz-btn-blueberry`, `.bz-btn-glow` | Vibrant blueberry gradient button with luminous focus/hover glow |
| Stat Metric Card | `.bz-stat-card` | Numeric dashboard metric card with uppercase label |
| Segmented Tabs | `.bz-tabs` | Pill-style segmented tab controller |

CSS Tokens:
- `--bz-blueberry: #3b82f6`
- `--bz-blueberry-dark: #1d4ed8`
- `--bz-blueberry-light: #eff6ff`
- `--bz-blueberry-glow: rgba(59, 130, 246, 0.35)`

---

### Robustness & Security Hardening

Borrowing battle-tested resilience patterns from React 19 and Vue 3.5:

- **Recursion Guard (`MAX_UPDATE_DEPTH = 100`)**: Halts runaway reactive update cascades before stack overflow, logging clear diagnostics via `reportError()`.
- **Automatic URL Sanitization**: Protects `href`, `src`, and `action` against dangerous `javascript:`, `vbscript:`, and `data:text/html` payloads.
- **Hydration Mismatch Recovery**: Gracefully aligns mismatched SSR nodes (such as ad injector insertions or SSR whitespace drifts) without desynchronizing sibling DOM trees.
- **Cycle Guarded Computed**: Computed getters that reference themselves fail with informative cycle warnings rather than silent crashes.

---

## 🔧 JavaScript API

```js
// Boot from a .breeze file
await Breeze.init('app.breeze', '#app');

// Mount from string
Breeze.mount(source, '#app');

// Reactive state
const counter = Breeze.state('count', 0);
counter.set(5);
counter.get();           // 5
counter.watch(v => console.log('changed to', v));

// Direct state access
Breeze.setState('count', 10);
Breeze.getState('count');   // 10

// Watch
Breeze.watch('count', (newVal, oldVal) => {});

// Computed
Breeze.computed('doubled', ['count'], n => n * 2);

// Routing
Breeze.route('#about', path => console.log('navigated to', path));
Breeze.navigate('#about');

// Event bus
Breeze.on('my-event', data => console.log(data));
Breeze.emit('my-event', { value: 42 });

// DOM helpers
Breeze.query('#app');
Breeze.queryAll('.bz-card');

// Fetch (auto-parses JSON) — legacy one-liner, kept for back-compat
const data = await Breeze.fetch('/api/posts');

// Plugin
Breeze.plugin('myPlugin', {
  install(api) { /* runs at registration time */ },
  actions: {
    myAction(action, event, el) { /* custom action handler */ }
  }
});
```

---

## 🌐 HTTP / Data Layer

Breeze ships a production-grade, **dependency-free** data layer in
`breeze-http.js`. It is a separate, tree-shakeable module built entirely on web
standards (`fetch`, `Headers`, `URL`, `AbortController`) so the core stays tiny
— load it and it installs itself onto `Breeze`. Full guide:
[`docs/http.md`](docs/http.md).

```js
// Simple cases are tiny
const users = await Breeze.http.get('/api/users');
await Breeze.http.post('/api/users', { name: 'Ada' });   // auto JSON body

// Complex cases are still one call
const api = Breeze.createClient({
  baseURL: 'https://api.example.com/v1',
  timeout: 10_000,
  retry: { attempts: 3 },                 // exponential backoff + jitter + Retry-After
  cache: { ttl: 30_000, swr: 300_000 },   // TTL + stale-while-revalidate + dedup
  auth: () => localStorage.getItem('token'),
  onUnauthorized: refreshSession,          // single-flight 401 refresh + retry
});

const page = await api.get('/orders', { params: { status: 'open', page: 2 } });

// Typed errors — branch on code, never string-match messages
try { await api.get('/x'); }
catch (e) { if (e.code === 'HTTP' && e.status === 404) notFound(); }

// Reactive async state bound to Breeze signals
const orders = Breeze.resource(({ signal }) => api.get('/orders', { signal }), { initialData: [] });
orders.data.value; orders.loading.value; orders.error.value;
orders.refetch(); orders.mutate(list => [...list, draft]);   // optimistic
```

Highlights: GET/POST/PUT/PATCH/DELETE · JSON/text/binary/stream · 204 & empty
bodies · query serialization · timeouts · `AbortController` cancellation ·
configurable retries with exponential backoff + jitter + `Retry-After` ·
request/response/error interceptors · auth + single-flight token refresh ·
in-memory caching, request dedup/coalescing, and stale-while-revalidate ·
optimistic updates · one typed `HttpError`. Measured overhead: **~2ms median**
over raw `fetch()+.json()` on an uncached request (14.06ms vs. 12.01ms
median; cache hits are ~12x faster than a fresh request) — see
[benchmark.md §16](benchmark.md#16-http--data-layer-client-overhead)
(`npm run bench:http`).

---

## 🛠️ CLI Reference

### `breeze init [name]` / `breeze create [name]`

Scaffold a new project with all necessary files and runtimes:

```bash
breeze init my-app
cd my-app
npm run dev
```

Instantly creates and populates:
- `index.html` — bootstrapper
- `app.breeze` — starter template
- `package.json` — project manifest
- `breeze.js` & `breeze.css` — runtime (ready to use)
- `.gitignore` — sensible defaults

The project is **immediately runnable** — no manual copying of runtime files required.

---

### `breeze dev [dir] [port]`

Start a development server with **live reload** (default port: 3000):

```bash
breeze dev              # serve current directory on :3000
breeze dev 4000        # serve current directory on :4000
breeze dev showcase    # serve the 'showcase' directory on :3000
breeze dev showcase 5000  # serve 'showcase' on :5000 (args in any order)
```

Features:
- Serves all static files with correct MIME types
- Watches `.html`, `.breeze`, `.css`, `.js` for changes
- Injects a **Server-Sent Events** live-reload script into HTML responses
- SPA fallback — unknown paths serve `index.html`
- Directory argument is optional; numeric args are treated as port numbers

---

### `breeze build [file] [flags]`

Build to `dist/index.html`:

```bash
breeze build app.breeze
breeze build app.breeze --spa --minify
```

| Flag | Description |
|---|---|
| `--spa` | Inline `breeze.js` for a fully self-contained file |
| `--minify` | Minify HTML, CSS, and JS output |

Reports file sizes after build.

---

### `breeze serve [dir] [port]`

Serve a static directory (default: `dist`, port: `8080`):

```bash
breeze serve
breeze serve dist 9000
```

---

## 🎨 CSS Utility Classes

### Layout

| Class | Description |
|---|---|
| `.bz-center` | Flex column, centred |
| `.bz-flex` | `display: flex` with `gap` |
| `.bz-grid-2/3/4` | CSS Grid columns |
| `.bz-wrap` | `max-width` container, centred |
| `.bz-pad-sm/md/lg/xl` | Padding scale |
| `.bz-gap-sm/md/lg` | Gap scale |

### Color / Theme

| Class | Description |
|---|---|
| `.bz-dark` | Dark background section |
| `.bz-light` | Off-white background section |
| `.bz-primary/secondary/accent` | Brand colour text/bg |

### Effects

| Class | Description |
|---|---|
| `.bz-shadow` | Medium box shadow |
| `.bz-hover-lift` | Lifts card on hover |
| `.bz-hover-glow` | Glow on hover |
| `.bz-hover-scale` | Scales on hover |
| `.bz-rounded` | Border radius |

---

## 🆚 Comparison

| Feature | Breeze v2.5.0 | React 19 | Svelte | Vue 3.5 | Vanilla HTML |
|---|:---:|:---:|:---:|:---:|:---:|
| ESM Bundle Size (gzip) | **46.78 KB** (`breeze.mjs`) | 66.47 KB | ~10 KB | 59.73 KB | 0 |
| Standalone UMD (gzip) | 75.86 KB (`breeze.js`) | 66.47 KB | N/A | 59.73 KB | 0 |
| Build step optional | ✅ | ❌ | ❌ | ❌ | ✅ |
| Reactive state | ✅ `alien-signals` (`Object.is`, `dispose`, `autoBatch`) | ✅ Hooks | ✅ Runes | ✅ Reactivity | ❌ |
| Client routing | ✅ `path-to-regexp` + `ufo` (`aria-current`, guards) | ✅ | ❌ | ❌ | ❌ |
| Security hardening | ✅ `DOMPurify`, `xss`, `sanitize-url`, `destr`, `he` | Partial | Partial | Partial | Manual |
| React/Vue/Web Interop | ✅ React 18/19 `createRoot`, Vue 3 & Custom Elements | N/A | N/A | N/A | ❌ |
| SSR + hydrate | ✅ (parity + `lru-cache` + safe `setSafeHTML`) | ✅ | ✅ | ✅ | ❌ |
| Forms/i18n/a11y | ✅ Valibot/Zod `createForm`, `focus-trap`, `i18n` | ❌ | ❌ | ❌ | ❌ |
| Design system | ✅ (`breeze.css` + `lightningcss` `breeze.min.css`) | ❌ | ❌ | ❌ | ❌ |
| Audited package tree | 67 direct (`0` vulns) | ~1,400 dev tree | ~200 | ~350 dev tree | 0 |

---

## 📊 Benchmarks

**[`benchmark.md`](benchmark.md) is the single source of truth for every measured number** across this repository.

Measured on `Windows_NT 10.0.26300 x64`, Intel Pentium N3700 @ 1.60 GHz (4 threads), Node v24.20.0, Headless Edge/Chromium (`Edg/158.0.4370.45` CDP) with `--expose-gc` and median/p95/min/max/sd telemetry:

- **#1 DBMonster Throughput:** **22.3 FPS** (`40.3 ms` median frame) vs. React 19 (`44.0 ms`), Vanilla JS (`46.1 ms`), Vue 3 (`52.7 ms`), Preact 10 (`53.2 ms`).
- **#1 Krausest Update Every 10th Row:** **44.3 ms** median across all 5 frameworks.
- **Krausest Row Swap:** **44.1 ms** median vs. React 19 (`312.6 ms` — **7.1× faster**).
- **#1 Wide 1×1000 & Deep 25-Level Trees:** **66.2 ms** wide (**2.05× faster than React 19: `135.9 ms`**) and **55.8 ms** deep.
- **#1 Enterprise 30k-Cell Data Grid:** **255.6 ms** initial render and **281.3 ms** in-place update (**7.9× faster than unkeyed Vanilla: `2,222.9 ms`**).
- **Full-Page SSR & Serialization:** **10,077 ops/sec** pre-parsed AST / **9,930 ops/sec** raw DSL (`bench:ssr`), **0.34 ms** per page (`bench.js`), and **13.6×–17.0× faster** precompiled bulk row serialization (`bench:bulk`).
- **Auto-Batch Coalescing:** **6.391 ms** for 5,000 paired mutations with `Breeze.autoBatch(true)` — **3.54× faster** than unbatched (`22.632 ms`).
- **HTTP Data Layer:** **~31.76 µs/request** client overhead with `55,975 ops/sec` (`6.3× faster`) `lru-cache` hits.

**Honest architectural trade-offs:**
- Standalone zero-build `breeze.js` is `75.86 KB gzip` (`227.7 KB` raw) because inline sanitizers (`DOMPurify`, `xss`), `valibot`, `focus-trap`, and routing libraries ship directly in the browser script; app bundlers consuming `breeze.mjs` get **46.78 KB gzip** (smaller than Vue 3 & React 19).
- In CPU-saturated continuous animation frames (Suite 10, N3700), Breeze averaged `16.9 FPS` vs. React `31.3 FPS` / Preact `30.1 FPS`.

See [benchmark.md](benchmark.md) and raw telemetry in [`benchmarks/results.json`](benchmarks/results.json).

```bash
npm run bench:all          # Run all 17 suites -> benchmarks/results.json
npm run bench              # Root Node micro-benchmarks (bench.js)
```

---

## 🌐 Browser Support

| Browser | Minimum version |
|---|---|
| Chrome / Edge | 88+ |
| Firefox | 85+ |
| Safari | 14+ |
| iOS Safari | 14+ |

---

## 📁 Project Structure

```
breeze-framework/
├── src/
│   ├── core/           # Acyclic ES Module DAG (config, reactive, state, parser, renderer, ssr, adapters, ...)
│   └── http/           # HTTP data layer (ufo, lru-cache, destr, statuses, p-retry, p-timeout)
├── breeze.js / .mjs / .cjs       # Generated Browser UMD, Modular ESM, and Node CJS runtimes
├── breeze-http.js / .mjs / .cjs  # Generated HTTP data layer distributions
├── breeze.css / breeze.min.css   # Utility design system + lightningcss production stylesheet
├── breeze.d.ts / breeze-http.d.ts# Verified TypeScript declarations (`npm run typecheck`)
├── breeze-cli.js       # CLI toolkit (init, dev, build, serve, check --types, doctor, profile, bench)
├── docs/               # architecture.md, security.md, dsl.md, http.md, type-checking.md
├── benchmark.md        # Comprehensive empirical benchmark report (17 suites + bench.js)
├── showcase/           # Showcase app coded declaratively in showcase/app.breeze
├── test/               # Node test suite (218 passing tests across 25 suites)
└── package.json
```

### Crucial Documentation

- [`docs/security.md`](docs/security.md) — XSS defenses, entity-decoded URL sanitization, prototype pollution guards, HTTP & CLI hardening.
- [`docs/architecture.md`](docs/architecture.md) — Acyclic ESM module DAG and multi-format `esbuild` pipeline.
- [`docs/dsl.md`](docs/dsl.md) — Authoritative `.breeze` grammar (`@each`/`@elif`, `[class:...]`, `[:attr=...]`, `@event.prevent/.enter`).
- [`docs/http.md`](docs/http.md) — Production `breeze-http` client, SWR cache, retries, and reactive `resource()`.
- [`docs/type-checking.md`](docs/type-checking.md) — Structural TypeScript & JSON/YAML schema verification via `breeze check --types`.

---

## 🛠️ CLI Reference

The Breeze CLI (`breeze-cli.js`) uses `lightningcss`, `esbuild`, `chokidar`, `fast-glob`, `ignore`, `mime-types`, `Ajv`, `yaml`, `fastest-levenshtein`, `picocolors`, and `semver` for production builds, type checking, code generation, diagnostics, and static serving.

```bash
# Global syntax
breeze <command> [options]
```

### Commands

| Command | Arguments / Flags | Description |
| :--- | :--- | :--- |
| `init` (alias `create`) | `[name] [--template minimal\|counter\|default] [--force]` | Scaffold a new ready-to-run project with runtime & type definitions |
| `dev` | `[dir] [--port 3000] [--host localhost] [--open] [--cors]` | Start live reload server with SSE, port collision recovery, and fallback runtime |
| `build` | `[file] [--out-dir dist] [--minify] [--spa] [--watch] [--clean]` | Compile to static HTML with SSG, Brotli/Gzip auto-compression, and asset copying |
| `serve` (alias `preview`) | `[dir] [--port 8080] [--host localhost] [--open]` | Static production preview server with Brotli/Gzip content negotiation |
| `generate` (alias `g`) | `<kind> <name> [dir] [--force]` | Scaffold `component`, `page`, `route`, `store`, `service`, or `test` |
| `lint` | `[target] [--fix]` | Inspect `.breeze` files for tab indentation, formatting, or directive issues |
| `format` (alias `fmt`) | `[targets...] [--check]` | Normalize indentation to 2 spaces; `--check` validates for CI workflows |
| `check` | `[target] [--types] [--schema types.ts] [--strict]` | Strict parse + SSR smoke test, or static type-checking against schema |
| `doctor` (alias `info`) | — | Inspect system environment, Node.js version, and project health checks |
| `clean` | `[--all]` | Clean build output (`dist/`, `.breeze/`, compressed bundles) |
| `profile` | `[file]` | Benchmark parser throughput, SSR speed, and memory usage |
| `bench` | — | Run full framework performance benchmark suite |
| `help` | `[command]` | Display help manual for any command |

### Examples

```bash
# 1. Create a project with counter template
breeze init my-app --template counter

# 2. Start dev server on port 4000 and open browser
breeze dev --port 4000 --open

# 3. Generate a new component and unit test
breeze generate component UserCard
breeze generate test UserCard

# 4. Run static type checking against TypeScript schema
breeze check --types --schema types.ts

# 5. Format all templates or verify in CI
breeze format
breeze format --check

# 6. Production build with minification and watch mode
breeze build app.breeze --minify --out-dir dist-prod --watch

# 7. Preview production build
breeze preview dist-prod --port 9000
```

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/my-feature`
3. Edit modular sources under `src/core/` or `src/http/` and run `npm run build:core`
4. Verify `npm test`, `npm run lint`, `npm run typecheck`, and `npm audit` pass cleanly
5. Open a pull request

---

## 🔧 Troubleshooting

### Elements render in the wrong place

**Cause:** Tabs used for indentation instead of spaces.

Breeze uses **2 spaces per level**. Tabs and spaces mixed together cause silent nesting errors.

**Fix:** Check your `.breeze` file — editor settings or pasted code may have introduced tabs. Convert all indentation to 2-space sequences.

---

### `--minify` produces broken output

**Fixed in v1.0.1+:** Earlier versions had a bug where minified HTML collapsed whitespace inside `<script>` tags, breaking inlined JavaScript (particularly trailing `//` comments).

If upgrading from an older version, rebuild with `--spa --minify`.

---

### Parser warnings about malformed directives

Breeze emits clear, line-numbered warnings if your `.breeze` syntax is off:

```
[Breeze] Line 12: tab indentation detected.
[Breeze] Line 15: Malformed @state: "@state count = [1,2,3]". Expected: @state name = value
[Breeze] Line 8: @theme block is missing a closing "}"
```

Fix the indicated line; the parser tries to recover but invalid syntax may cause partial or incorrect output.

---

## 📄 License

[MIT](LICENSE) © 2026 Breeze Framework Contributors
