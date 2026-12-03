# Breeze Framework v2.5.0 — Empirical Benchmark Suite & Technical Performance Report

> **Standard of Reproducibility**: Every metric in this report was measured directly from runnable scripts in [`benchmarks/`](benchmarks/) and [`bench.js`](bench.js) on Windows (`Windows_NT 10.0.26300 x64`, Intel Pentium N3700 @ 1.60 GHz, Node v24.20.0, Headless Edge/Chromium `Edg/158.0.4370.45` CDP). Reproduce any number with the commands in [§7 Reproduction Runbook](#7-reproduction-runbook).

---

## 1. Executive Summary & Balanced Framework Matrix

Breeze v2.5.0 transitions the codebase to an **acyclic ESM core** backed by **67 vetted open-source libraries** (`0` `npm audit` vulnerabilities) while preserving compiled row serialization, `_bzPatchTargets` direct DOM text pointers, O(1) virtual list clamping, and `alien-signals` push-pull reactivity.

This report evaluates **Breeze v2.5.0** against official production distributions of **Vanilla JavaScript**, **Preact 10.29.8**, **Vue 3.5.42**, and **React 19.3.0** across 17 consolidated benchmark suites plus `bench.js`.

### 📊 Multi-Framework Balanced Scorecard (Measured Dec 2026)

| Workload Domain | Top Performer | Second Place | Breeze v2.5.0 Standing | Architectural Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **Modular ESM Footprint (`breeze.mjs`)** | **Preact 10** (4.80 KB gzip) | **Breeze ESM** (46.78 KB gzip) | **#2 of 5** (46.78 KB gzip / 38.11 KB br) | Externalized npm deps deduplicate cleanly in app bundlers, shipping smaller than Vue 3 (59.73 KB) & React 19 (66.47 KB). |
| **Standalone Browser UMD (`breeze.js`)** | **Preact 10** (4.80 KB gzip) | **Vue 3** (59.73 KB gzip) | **75.86 KB gzip** (227.7 KB raw, 0.725 ms parse) | Zero-build single `<script>` includes inline DOMPurify, xss, focus-trap, path-to-regexp, valibot, alien-signals, and CSS UI runtime. |
| **DBMonster Pacing & Throughput** | **Breeze v2.5** (**40.3 ms / 22.3 FPS**) | React 19 (44.0 ms / 22.0 FPS) | **#1 of 5** | Direct `_bzPatchTargets` text node pointers mutate live text without virtual DOM diffing. |
| **Krausest Update Every 10th Row** | **Breeze v2.5** (**44.3 ms**) | Vanilla JS (45.6 ms) | **#1 of 5** | Keyed compiled row patchers update targets directly in place. |
| **Krausest Row Swap (4 & 997)** | **Vanilla JS** (43.5 ms) | **Breeze v2.5** (**44.1 ms**) | **#2 of 5** (**7.1× faster than React 19: 312.6 ms**) | Direct keyed DOM node swap avoids React's intervening row reconciliation. |
| **Wide Flat Component Tree (1×1000)** | **Breeze v2.5** (**66.2 ms**) | Vue 3 (101.8 ms) | **#1 of 5** (**2.05× faster than React 19: 135.9 ms**) | Flat direct element creation without synthetic component fiber wrappers. |
| **Deep Tree (25 Levels)** | **Breeze v2.5** (**55.8 ms**) | Vue 3 (57.2 ms) | **#1 of 5** | Minimal overhead across deep structural nesting (React: 62.4 ms, Preact/Vanilla: 61.3 ms). |
| **Form Controls (100 Inputs)** | **Vanilla JS** (70.6 ms) | **Breeze v2.5** (**77.9 ms**) | **#1 Framework** (**2.71× faster than React 19: 210.8 ms**) | Direct element input bindings without controlled-component re-render cycles. |
| **Enterprise Data Grid Mount (30k cells)** | **Breeze v2.5** (**255.6 ms**) | React 19 (295.8 ms) | **#1 of 5** (**8.3× faster than Vanilla: 2,113.2 ms**) | Precompiled chunk row serialization generates bulk grid rows cleanly in one pass. |
| **Enterprise Data Grid In-Place Update** | **Breeze v2.5** (**281.3 ms**) | React 19 (307.8 ms) | **#1 of 5** (**7.9× faster than Vanilla: 2,222.9 ms**) | Keyed direct cell patching isolates dirty cells immediately. |
| **Auto-Batch Signal Coalescing** | **`autoBatch(true)`** (**6.391 ms**) | `batch()` (15.025 ms) | **3.54× faster** than unbatched (22.632 ms) | `alien-signals` batching coalesces 5,000 synchronous writes into one microtask flush. |
| **TodoMVC Edit 20 / Clear Completed** | **Breeze v2.5** (**7.2 ms / 7.3 ms**) | React 19 (11.9 ms / 12.5 ms) | **#1 of 5** | Direct surgical row text patching and keyed DOM removal. |

---

## 2. Test Environment & Scientific Controls

All results in [`benchmarks/results.json`](benchmarks/results.json) were recorded with `--expose-gc`, warmup discards, clean temporary Chromium profiles per framework, and median + p95 + min/max + standard deviation reporting (`n = 5` Chrome runs per op for multi-framework CDP suites, `n = 7`–`30` for Node throughput suites).

### Hardware & Software Matrix

| Attribute | Measured Environment |
| :--- | :--- |
| **Operating System** | Windows (`Windows_NT 10.0.26300 x64`) |
| **CPU** | Intel(R) Pentium(R) CPU N3700 @ 1.60 GHz (4 threads) |
| **Node.js** | v24.20.0 |
| **Browser Engine** | Headless Edge/Chromium CDP (`Edg/158.0.4370.45`) |
| **Peer Frameworks** | React 19.3.0, Vue 3.5.42, Preact 10.29.8, Vanilla JS |
| **Breeze Build** | v2.5.0 (`node scripts/build-core.js`) |

---

## 3. Empirical Results: 17 Consolidated Suites + `bench.js`

### Domain I: Server-Side Rendering, Serialization & Parsing

#### Suite 2: Full-Page SSR Throughput (`npm run bench:ssr`)
7 samples × 2,000 full-page renders (`2,453 B` output HTML):

| Rendering Engine | Median Throughput | p95 | Min–Max Range | Mean Latency | Output Size |
| :--- | ---: | ---: | ---: | ---: | :---: |
| **Native JS Template Literals** | **126,202 ops/s** | 144,652 ops/s | 114,950–144,652 | 7.9 µs | 2,278 B |
| **Virtual DOM Serializer (Preact-style ref)** | **17,818 ops/s** | 18,055 ops/s | 14,375–18,055 | 56.1 µs | 2,289 B |
| **Breeze SSR (pre-parsed AST)** | **10,077 ops/s** | 11,024 ops/s | 8,516–11,024 | 99.2 µs | 2,453 B |
| **Breeze SSR (raw DSL string)** | **9,930 ops/s** | 10,548 ops/s | 9,561–10,548 | 100.7 µs | 2,453 B |

*(Paired A/B note: Comparing `0343add` v2.3 against v2.5 (`benchmarks/ssr-ab-runner.js`) measures **1.28× faster** on component-heavy (18.444 -> 14.415 ms) and **3.11× faster** on text-heavy (29.035 -> 9.327 ms); text/nav HTML differs deliberately from v2.3 because v2.5 fixes quoted `#0` false ID extraction and adds accessible `type="button" aria-expanded="false"` on `@nav` toggle buttons.)*

#### Suite 14: Bulk Row Serialization Speedup (`npm run bench:bulk`)
10,000 data items, 7 samples × 30 iterations:

| Template Complexity | Precompiled Serializer | Uncompiled AST Traversal | Speedup |
| :--- | ---: | ---: | :---: |
| **3-Column Table Row (10,000 rows)** | **22.26 ms** (p95 25.02 ms) | 301.67 ms (p95 324.26 ms) | **13.6× faster** |
| **Deeply Nested Card (10,000 cards)** | **49.27 ms** (p95 55.09 ms) | 835.87 ms (p95 886.78 ms) | **17.0× faster** |

#### Suite 15: First-Load Parse Latency (`npm run bench:parse`)
2,003-line template (106.3 KB, 30 iterations):
- **Cold Parse (`noCache: true`)**: **18.74 ms** median (p95 28.04 ms, min 17.50 ms, max 41.11 ms)
- **Warm Parse (`lru-cache` hit)**: **0.00 ms** median (p95 0.01 ms)

---

### Domain II: Client DOM Lifecycle & Browser CDP Benchmarks

#### Suite 3: DBMonster Frame-Callback Throughput (`npm run bench:dbmonster`)
| Framework | Effective FPS | Median Frame ms | Avg Frame ms |
| :--- | :---: | ---: | ---: |
| **Breeze v2.5.0** | **22.3 FPS** | **40.3 ms** | **44.90 ms** |
| **React 19** | 22.0 FPS | 44.0 ms | 45.41 ms |
| **Vanilla JS** | 20.4 FPS | 46.1 ms | 49.11 ms |
| **Preact 10** | 17.9 FPS | 53.2 ms | 55.94 ms |
| **Vue 3** | 17.8 FPS | 52.7 ms | 56.10 ms |

#### Suite 4: Krausest DOM Lifecycle (`npm run bench:public`, median ms)
| Action | Breeze | Vanilla JS | Preact 10 | Vue 3 | React 19 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Create 1,000 rows** | 546.0 ms | 465.4 ms | 512.5 ms | **461.3 ms** | 498.3 ms |
| **Update every 10th row** | **44.3 ms** | 45.6 ms | 66.4 ms | 50.4 ms | 57.5 ms |
| **Select row** | 12.3 ms | **11.6 ms** | 28.4 ms | 12.3 ms | 13.3 ms |
| **Swap rows (4 & 997)** | 44.1 ms | **43.5 ms** | 58.0 ms | 46.5 ms | 312.6 ms |
| **Delete single row** | 74.8 ms | **53.3 ms** | 80.5 ms | 62.9 ms | 62.7 ms |
| **Append 1,000 rows** | 487.3 ms | **464.9 ms** | 655.1 ms | 474.6 ms | 471.0 ms |
| **Clear rows** | 27.5 ms | **20.3 ms** | 25.4 ms | 29.7 ms | 40.2 ms |
| **Create 10,000 rows** | 5,552.9 ms | 5,265.3 ms | 5,265.5 ms | **4,889.9 ms** | 9,247.9 ms |
| **Post-GC Retained Heap** | 1,415.3 KB | **649.6 KB** | 753.1 KB | 1,571.1 KB | 4,261.4 KB |

#### Suite 7: Workload Families (`npm run bench:families`)
| Scenario | Breeze | Vanilla JS | Preact 10 | Vue 3 | React 19 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Wide tree (1×1000)** | **66.2 ms** | 116.6 ms | 106.4 ms | 101.8 ms | 135.9 ms |
| **Deep tree (depth 25)** | **55.8 ms** | 61.3 ms | 61.3 ms | 57.2 ms | 62.4 ms |
| **Form typing (100 inputs)** | 77.9 ms | **70.6 ms** | 92.1 ms | 95.9 ms | 210.8 ms |

#### Suite 12: Enterprise 30,000-Cell Data Grid (`npm run bench:datagrid`)
| Operation | Breeze | Vanilla JS | Preact 10 | Vue 3 | React 19 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Render 5,000 rows × 6 cols** | **255.6 ms** | 2,113.2 ms | 308.8 ms | 313.6 ms | 295.8 ms |
| **Sort 5,000 rows** | 2,063.4 ms | **1,753.1 ms** | 2,308.0 ms | 1,778.6 ms | 2,067.5 ms |
| **Filter rows** | 517.7 ms | **410.8 ms** | 516.8 ms | 454.9 ms | 529.8 ms |
| **Reset filter** | 2,276.8 ms | 1,892.4 ms | 2,035.4 ms | 1,851.6 ms | **1,846.7 ms** |
| **In-place update (1,000 cells)** | **281.3 ms** | 2,222.9 ms | 329.5 ms | 330.4 ms | 307.8 ms |

#### Suite 9: TodoMVC Interactive Flow (`npm run bench:todomvc`)
| Step | Breeze | Vanilla JS | Preact 10 | Vue 3 | React 19 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Total Scenario Median** | 111.7 ms | 151.4 ms | 112.3 ms | 108.3 ms | **105.8 ms** |
| **Edit 20 tasks** | **7.2 ms** | 24.3 ms | 13.9 ms | 13.9 ms | 11.9 ms |
| **Clear completed** | **7.3 ms** | 17.1 ms | 17.0 ms | 13.2 ms | 12.5 ms |

#### Suite 6: Page-Load Arrival (`npm run bench:pageload`, median ms)
| Profile | Breeze | Vanilla JS | Preact 10 | Vue 3 | React 19 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Desktop FMP / DCL** | 367.8 ms / 342.8 ms | 233.9 ms / 64.1 ms | 271.1 ms / 120.6 ms | 343.8 ms / 311.1 ms | 364.1 ms / 220.5 ms |
| **Emulated Mobile (4× Slow 3G)** | **945.5 ms** / 920.7 ms | 691.5 ms / 114.2 ms | 677.0 ms / 658.1 ms | 988.3 ms / 967.3 ms | 1,114.5 ms / 1,084.0 ms |

---

### Domain III: Reactivity, Memory & Node Micro-Suites

#### Suite 17: Signal & Auto-Batch Reactivity (`npm run bench:signals`)
| Mode | Median | p95 | Min–Max | Speedup |
| :--- | ---: | ---: | ---: | :---: |
| **Unbatched Synchronous (5k writes)** | 22.632 ms | 23.667 ms | 22.133–26.516 ms | 1.00× |
| **Explicit `batch()` (5k pairs)** | 15.025 ms | 16.133 ms | 14.667–17.958 ms | **1.51×** |
| **`autoBatch(true)` (5k pairs)** | **6.391 ms** | **6.552 ms** | 6.174–6.748 ms | **3.54× faster** |
| **Signal Create + `dispose()` (10k)** | 27.894 ms | 89.888 ms | 26.912–95.982 ms | — |

#### Suite 11: Multi-Cycle Memory Stress (`npm run bench:memory`)
- **Breeze**: Baseline `1.15 MB` -> Peak `3.24 MB` -> Post-GC `1.55 MB` (`+418.3 KB`, **No leak detected**)
- **Vanilla JS**: `+155.1 KB`, **React 19**: `+190.2 KB`, **Preact 10**: `+234.9 KB`, **Vue 3**: `+1,159.0 KB`

#### Suite 5: v2 Node Micro-Suites (`npm run bench:v2`)
- `mount-10k`: **22.37 ms** AST / **14.33 ms** raw (10,000 rows)
- `update-1-row`: **76.84 ms** for 20,000 sets (**260,273 ops/sec**)
- `filter-search`: **3.18 ms** per filter+render50; `sort-1k`: **3.01 ms**; `nested-list`: **1.15 ms** / 1,000 leaves
- `form-validate`: **2.34 µs/form**; `route-match`: **3.006 µs/match** (`path-to-regexp` + `lru-cache`)
- `hydrate-string`: parse cached **0.002 ms**, fresh `0.12 ms`, SSR `0.041 ms`
- `todo-mvc`: **5.05 ms** for 200 cycles; `sustained`: unbatched `43.01 ms` vs batched **10.40 ms**

---

### Domain IV: Bundle Footprint, Build Scaling, HTTP & `bench.js`

#### Suite 1: Bundle Footprint & V8 Parse Latency (`npm run bench:bundle`)
| Distribution | Raw | Gzip (-9) | Brotli (-11) | V8 Compile | Notes |
| :--- | ---: | ---: | ---: | ---: | :--- |
| **Preact 10 (UMD)** | 11.17 KB | 4.80 KB | 4.35 KB | 0.064 ms | Core VDOM only |
| **Breeze v2.5 (ESM `breeze.mjs`)** | 222.24 KB | **46.78 KB** | **38.11 KB** | N/A (ESM) | Modular bundle w/ externalized audited deps |
| **Vue 3 (Prod Global)** | 163.62 KB | 59.73 KB | 53.10 KB | 0.608 ms | Global runtime |
| **React 19 + ReactDOM 19** | 214.33 KB | 66.47 KB | 56.92 KB | 0.582 ms | Global runtime |
| **Breeze v2.5 (Standalone `breeze.js`)** | 227.70 KB | 75.86 KB | 65.22 KB | 0.725 ms | Zero-config single file w/ DOMPurify, xss, valibot, focus-trap |

#### Suite 16: HTTP Data Layer Overhead (`npm run bench:http`)
- **Raw mock `fetch().json()` baseline**: `160.07 ms` (`12,495 ops/s`)
- **Breeze `http.get()` (no cache)**: `223.58 ms` (`8,945 ops/s`, **~31.76 µs/req** framework + `ufo` + `destr` + security check overhead)
- **Breeze `http.get()` (`lru-cache` hit)**: **35.73 ms** (**55,975 ops/s**, **6.3× faster** than fresh GET)
- **`encodeQuery()` serialization**: `27.55 ms` (`72,595 ops/s`)

#### Suite 13 & 8: Compiler & Build Scaling
- **200-module project (`bench:build-scale`)**: Cold `100.47 ms` (`1,991 mods/s`), Warm **0.11 ms** (**913.4× speedup**), Incremental **0.60 ms**
- **`bench:build-perf` (`n = 5`)**: Warm 1 file `1.35 ms`, 10 files `12.52 ms`, 100 files `75.42 ms`, Incremental `1.78 ms`

#### Root Micro-Benchmarks (`node bench.js`)
- Parse `example.breeze`: **0.00 ms** median (`456,096 KB/sec`); Extract SEO/Schema/AEO/GEO: **0.05 ms**
- `buildHTML`: normal `1.55 ms`, SPA `1.33 ms`, SPA+minify (`esbuild` + `lightningcss`) `188.26 ms`
- `renderToString` (full page): **0.34 ms** median; Signal read/write (10k): `6.11 ms`; Computed (5k): `11.14 ms`

---

## 6. Honest Trade-Offs & Limitations

1. **Standalone UMD vs. Modular ESM Size**: Standalone zero-build `breeze.js` is `75.86 KB gzip` (`227.7 KB raw`) because it embeds `DOMPurify`, `xss`, `focus-trap`, `path-to-regexp`, `valibot`, and `lru-cache` directly for CDN script-tag safety; bundler users consuming `breeze.mjs` get **46.78 KB gzip** with shared dependency deduplication. Preact 10 remains smallest (`4.80 KB gzip`) for VDOM-only projects.
2. **Sustained Animation Stress**: In Suite 10 (149 continuous animation frames on Pentium N3700), Breeze averaged `16.9 FPS` vs. React `31.3 FPS` / Preact `30.1 FPS` / Vanilla `31.8 FPS`.
3. **Production SPA+Minify Speed**: Invoking full `lightningcss` + `esbuild` minification over inline script blocks increases `buildHTML({ doMinify: true, doSpa: true })` median time to `188.26 ms` in build tooling in exchange for production-grade CSS/JS optimization.

---

## 7. Reproduction Runbook

```bash
node scripts/build-core.js
npm test
npm audit
node --expose-gc benchmarks/run-all.js
node bench.js
```

*Report measured on `2026-12-03`. Full JSON artifacts live in [`benchmarks/results.json`](benchmarks/results.json) and [`benchmarks/reports/`](benchmarks/reports/).*
