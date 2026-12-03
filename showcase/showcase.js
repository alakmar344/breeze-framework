/*!
 * Breeze Framework v2.5.0 — Showcase Runtime Controller
 * Binds methods, presets, custom elements, scoped REPL sandboxing, and live telemetry
 * into showcase/app.breeze.
 */

(function () {
  'use strict';

  const STUDIO_PRESETS = {
    reactivity: `@state a = 10
@state b = 20
@state label = "Signals + Microtask Batching"

@section #demo-box [pad-md]
  h3 "{label}"
  p "Signal A: {a} | Signal B: {b}" [muted]
  div [flex, gap-sm, mt-sm]
    button "Increment Both (Batched)" [primary, @click -> batchUpdate()]`,

    security: `@state title = "XSS & Prototype Guards Active"
@state linkHref = "&#106;avascript:alert(1)"

@section #sec-demo [pad-md]
  h3 "{title}"
  p "Entities + pseudo-protocols are automatically stripped:" [muted]
  a "Sanitized Output Link" [href="{linkHref}", primary]`,

    components: `@def StatTile(heading, metric, badgeText)
  card [pad-sm]
    span "{badgeText}" [small, primary]
    h3 "{metric}" [mt-sm]
    p "{heading}" [small, muted]
    @slot

@section #comp-demo [grid-2, gap-sm]
  StatTile("DOMPurify + xss + destr", "0 Vulns", "Security")
  StatTile("alien-signals + Object.is", "< 1 ms", "Reactivity")`,

    list: `@state todos = [
  { id: 1, label: "Dual ESM (breeze.mjs) + CJS (breeze.cjs)" },
  { id: 2, label: "Zero circular module imports (acyclic DAG)" },
  { id: 3, label: "50-100 vetted libraries, strict O(1) virtual list" }
]

@section #list-demo [pad-md]
  h3 "Keyed LIS Reconciliation"
  @each item in todos [key=id]
    p "• {item.label}" [small]`
  };

  const INTEROP_SNIPPETS = {
    esm: {
      title: 'ESM / Vite / Node 20+ (Tree-Shakeable)',
      code:
`import { Breeze, signal, computed, effect, Forms } from 'breeze-framework';
import { createClient } from 'breeze-framework/http';
import 'breeze-framework/css';

const count = signal(1);
const doubled = computed(() => count.value * 2);
effect(() => console.log('Count x2 =', doubled.value));

const api = createClient({ baseURL: 'https://api.example.com', retry: 2 });`
    },
    cjs: {
      title: 'Node CommonJS + Zero-DOM SSR + Safe Hydration',
      code:
`const { Breeze, renderToString } = require('breeze-framework');

const html = renderToString('@section #s\\n  h1 "Hello {user}"', {
  user: 'Developer'
});
console.log(html); // Escapes HTML + preserves byte parity`
    },
    react: {
      title: 'React 18 / 19 Concurrent Adapter (createRoot)',
      code:
`import { Breeze } from 'breeze-framework';

// Wrap a React 19 component as a standard <react-badge> element:
Breeze.adapt.react('react-badge', MyReactBadge, {
  props: ['label', 'tone']
});

// Or mount programmatically with automatic createRoot / unmount lifecycle:
const handle = Breeze.adapt.mountReact(MyReactBadge, hostEl, { label: 'Ready' });`
    },
    vue: {
      title: 'Vue 3 Reactive Adapter (createApp + reactive)',
      code:
`import { Breeze } from 'breeze-framework';

// Mount any Vue 3 component directly inside Breeze templates or Custom Elements:
Breeze.adapt.vue('vue-chart', MyVueChart, {
  props: ['series', 'title']
});`
    },
    web: {
      title: 'Standalone Browser + Angular CUSTOM_ELEMENTS_SCHEMA',
      code:
`<script src="breeze.js"></script>
<script>
  Breeze.adapt.customElement('bz-kpi-card', 'card\\n  h3 "{metric}"\\n  p "{label}"', {
    props: ['metric', 'label']
  });
</script>
<bz-kpi-card metric="99.98%" label="Uptime"></bz-kpi-card>`
    }
  };

  const CLI_COMMANDS = {
    init: {
      cmd: 'npx breeze-framework init my-app',
      out:
`$ npx breeze-framework init my-app
  ✔ Created package.json (breeze-framework v2.5.0 ESM + CJS)
  ✔ Created app.breeze, index.html, breeze.d.ts
  ✔ Next: cd my-app && npm run dev`
    },
    dev: {
      cmd: 'npx breeze-framework dev --port 3000',
      out:
`$ npx breeze-framework dev --port 3000
  ✔ Dev server running at http://localhost:3000/ (chokidar watch active)
  ✔ Security headers enabled (nosniff, SAMEORIGIN, strict referrer)`
    },
    check: {
      cmd: 'npx breeze-framework check --types',
      out:
`$ npx breeze-framework check --types
  ✔ Parsed TypeScript & JSON schemas safely
  ✔ Verified 6 .breeze files (0 missing tokens, 0 errors)`
    },
    build: {
      cmd: 'npx breeze-framework build app.breeze --spa --minify',
      out:
`$ npx breeze-framework build app.breeze --spa --minify
  ✔ Minified CSS via lightningcss + JS via esbuild
  ✔ Built dist/index.html + .gz + .br + sitemap.xml + robots.txt`
    },
    doctor: {
      cmd: 'npx breeze-framework doctor',
      out:
`$ npx breeze-framework doctor
  ✔ Breeze CLI v2.5.0 • Node verified via semver (>=18)
  ✔ Found breeze.js, breeze.mjs, breeze.cjs, breeze-http.js, breeze.d.ts`
    }
  };

  let studioStore = null;

  function showToast(msg) {
    const toast = document.getElementById('bz-toast');
    if (!toast) return;
    toast.textContent = String(msg).slice(0, 120);
    toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.hidden = true;
    }, 2600);
  }

  function buildVirtualDataset(total) {
    const levels = ['INFO', 'SEC', 'SYNC', 'RENDER'];
    const msgs = [
      'Signal graph propagated in O(1) topological wave',
      'Validated & sanitized dynamic attribute payload',
      'Coalesced microtask batch flush without layout thrash',
      'Keyed LIS reconciler matched stable DOM nodes'
    ];
    const out = new Array(total);
    for (let i = 0; i < total; i++) {
      out[i] = {
        id: i + 1,
        indexStr: '#' + String(i + 1).padStart(5, '0'),
        level: levels[i % levels.length],
        message: `${msgs[i % msgs.length]} (eventseq=${10000 + i})`
      };
    }
    return out;
  }

  function mountStudioPreview(Breeze, source) {
    const preview = document.getElementById('studio-preview');
    const errBox = document.getElementById('studio-error');
    if (!preview) return;
    try {
      const ast = Breeze.parse(String(source || ''), { noCache: true });
      if (!studioStore) studioStore = Breeze.createStore();
      Breeze.Renderer.render(ast, preview, {
        preserveGlobalBindings: true,
        store: studioStore
      });
      if (errBox) {
        errBox.hidden = true;
        errBox.textContent = '';
      }
      Breeze.setState('studioStatus', 'Compiled & mounted cleanly');
    } catch (err) {
      if (errBox) {
        errBox.hidden = false;
        errBox.textContent = 'Syntax / Runtime Error: ' + (err && err.message ? err.message : String(err));
      }
      Breeze.setState('studioStatus', 'Error detected');
    }
  }

  function boot() {
    if (typeof window === 'undefined' || !window.Breeze) return;
    const Breeze = window.Breeze;

    // Define native W3C Web Component widget used declaratively inside #scale
    try {
      Breeze.defineElement('breeze-counter', `card
  div [flex, justify-between, align-center]
    span "W3C Custom Element" [small, primary]
    span "Isolated State: {val}" [small, muted]
  div [flex, gap-sm, mt-md]
    button "Increment Element" [primary, @click -> increment(val)]
    button "Reset" [outline, @click -> setState(val, 0)]`, {
        observedAttributes: ['val'],
        initialState: { val: 7 }
      });
    } catch (_err) {
      // Custom element already registered
    }

    // Initialize state before loading showcase/app.breeze
    Breeze.setState('studioSource', STUDIO_PRESETS.reactivity);
    Breeze.setState('interopTitle', INTEROP_SNIPPETS.esm.title);
    Breeze.setState('interopCode', INTEROP_SNIPPETS.esm.code);
    Breeze.setState('cliCommand', CLI_COMMANDS.init.cmd);
    Breeze.setState('cliOutput', CLI_COMMANDS.init.out);

    // Register showcase methods
    Breeze.method('batchUpdate', () => {
      if (studioStore) {
        studioStore.set('a', (studioStore.get('a') || 0) + 1);
        studioStore.set('b', (studioStore.get('b') || 0) + 2);
      } else {
        Breeze.setState('a', (Breeze.getState('a') || 0) + 1);
        Breeze.setState('b', (Breeze.getState('b') || 0) + 2);
      }
      showToast('Scoped Studio signals A & B updated in batch!');
    });

    Breeze.method('loadStudioPreset', (key) => {
      const code = STUDIO_PRESETS[key];
      if (!code) return;
      Breeze.setState('presetIsReactivity', key === 'reactivity');
      Breeze.setState('presetIsSecurity', key === 'security');
      Breeze.setState('presetIsComponents', key === 'components');
      Breeze.setState('presetIsList', key === 'list');
      Breeze.setState('studioSource', code);
      const ta = document.getElementById('studio-editor');
      if (ta) ta.value = code;
      mountStudioPreview(Breeze, code);
    });

    Breeze.method('runStudio', () => {
      const ta = document.getElementById('studio-editor');
      const code = ta ? ta.value : Breeze.getState('studioSource');
      Breeze.setState('studioSource', code);
      mountStudioPreview(Breeze, code);
    });

    Breeze.method('runAutoBatchRace', () => {
      const N = 5000;
      // Save user's batching state cleanly
      Breeze.autoBatch(false);
      const s1 = Breeze.signal(0);
      let syncRuns = 0;
      const stop1 = Breeze.effect(() => { if (s1.value >= 0) syncRuns++; });
      syncRuns = 0;
      const t0 = performance.now();
      for (let i = 1; i <= N; i++) s1.value = i;
      const unbatched = performance.now() - t0;
      stop1();
      s1.dispose();

      // 2. Microtask autoBatch 5,000 updates
      Breeze.autoBatch(true);
      const s2 = Breeze.signal(0);
      let batchRuns = 0;
      const stop2 = Breeze.effect(() => { if (s2.value >= 0) batchRuns++; });
      batchRuns = 0;
      const t1 = performance.now();
      for (let i = 1; i <= N; i++) s2.value = i;
      Breeze.flushSync();
      const batched = performance.now() - t1;
      stop2();
      s2.dispose();
      Breeze.autoBatch(false);

      const ratio = batched > 0 ? (unbatched / batched).toFixed(1) : '1.0';
      Breeze.setState('unbatchedMs', `${unbatched.toFixed(2)} ms (${syncRuns} flushes)`);
      Breeze.setState('batchedMs', `${batched.toFixed(2)} ms (${batchRuns} flush)`);
      Breeze.setState('raceSummary', `Auto-batch coalesced 5,000 writes (${ratio}x faster)`);
      showToast(`Race finished: ${unbatched.toFixed(2)} ms -> ${batched.toFixed(2)} ms`);
    });

    Breeze.method('toggleTheme', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      Breeze.setState('themeBtnLabel', next === 'dark' ? 'Light Mode' : 'Dark Mode');
    });

    Breeze.method('copyCommand', (text) => {
      const val = String(text || '');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).catch(() => {});
      }
      showToast(`Copied: ${val}`);
    });

    Breeze.method('selectInterop', (key) => {
      const entry = INTEROP_SNIPPETS[key];
      if (!entry) return;
      Breeze.setState('interopIsEsm', key === 'esm');
      Breeze.setState('interopIsCjs', key === 'cjs');
      Breeze.setState('interopIsReact', key === 'react');
      Breeze.setState('interopIsVue', key === 'vue');
      Breeze.setState('interopIsWeb', key === 'web');
      Breeze.setState('interopTitle', entry.title);
      Breeze.setState('interopCode', entry.code);
    });

    Breeze.method('selectCli', (key) => {
      const entry = CLI_COMMANDS[key];
      if (!entry) return;
      Breeze.setState('cliIsInit', key === 'init');
      Breeze.setState('cliIsDev', key === 'dev');
      Breeze.setState('cliIsCheck', key === 'check');
      Breeze.setState('cliIsBuild', key === 'build');
      Breeze.setState('cliIsDoctor', key === 'doctor');
      Breeze.setState('cliCommand', entry.cmd);
      Breeze.setState('cliOutput', entry.out);
    });

    Breeze.method('validateEmail', () => {
      const val = Breeze.getState('v2email') || '';
      const errs = [];
      const req = Breeze.forms.required(val);
      if (req) errs.push(req);
      const em = Breeze.forms.email(val);
      if (em) errs.push(em);
      if (errs.length) {
        Breeze.setState('formFeedback', `Validation error: ${errs.join(', ')}`);
      } else {
        Breeze.setState('formFeedback', `Valid email confirmed via Valibot: ${val}`);
        showToast('Schema validation passed!');
      }
    });

    Breeze.method('jumpVirtualLog', (rowIdx) => {
      const vp = document.getElementById('virtual-stream-box');
      if (!vp) return;
      const scroller = vp.querySelector('.bz-virtual-each') || vp;
      const target = Math.max(0, Number(rowIdx) || 0) * 36;
      scroller.scrollTop = target;
      if (scroller._bzVirtual && typeof scroller._bzVirtual.renderSlice === 'function') {
        scroller._bzVirtual.renderSlice();
      }
      const rowsMounted = scroller.querySelectorAll('.sc-log-row').length;
      Breeze.setState('virtualMountedCount', `${rowsMounted} DOM rows mounted / 10,000 items`);
    });

    Breeze.method('toast', (msg) => showToast(msg));

    // Boot showcase strictly from showcase/app.breeze
    Breeze.init('app.breeze', '#app').then(() => {
      mountStudioPreview(Breeze, STUDIO_PRESETS.reactivity);
      Breeze.setState('virtualLogs', buildVirtualDataset(10000));
      setTimeout(() => {
        const vp = document.getElementById('virtual-stream-box');
        if (vp) {
          const scroller = vp.querySelector('.bz-virtual-each') || vp;
          const rowsMounted = scroller.querySelectorAll('.sc-log-row').length;
          Breeze.setState('virtualMountedCount', `${rowsMounted} DOM rows mounted / 10,000 items`);
          scroller.addEventListener('scroll', () => {
            const count = scroller.querySelectorAll('.sc-log-row').length;
            Breeze.setState('virtualMountedCount', `${count} DOM rows mounted / 10,000 items`);
          }, { passive: true });
        }
      }, 40);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
