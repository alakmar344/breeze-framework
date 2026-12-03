'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Window: HappyWindow } = require('happy-dom');
const { parseHTML: linkedomParse } = require('linkedom');
const v = require('valibot');
const { z } = require('zod');

const { Breeze } = require('../breeze.js');
const BreezeHttp = require('../breeze-http.js');

function installHappyDom(fn) {
  const win = new HappyWindow({ url: 'https://breeze.test/' });
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    Node: globalThis.Node,
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
    Event: globalThis.Event,
    CustomEvent: globalThis.CustomEvent,
    CSS: globalThis.CSS,
    customElements: globalThis.customElements,
    React: globalThis.React,
    ReactDOM: globalThis.ReactDOM,
    ReactDOMClient: globalThis.ReactDOMClient,
    Vue: globalThis.Vue
  };

  Object.assign(globalThis, {
    window: win,
    document: win.document,
    Node: win.Node,
    Element: win.Element,
    HTMLElement: win.HTMLElement,
    Event: win.Event,
    CustomEvent: win.CustomEvent,
    CSS: win.CSS || { escape: (s) => String(s).replace(/[^\w-]/g, '\\$&') },
    customElements: win.customElements
  });

  try {
    return fn(win);
  } finally {
    for (const k of Object.keys(prev)) {
      if (prev[k] === undefined) delete globalThis[k];
      else globalThis[k] = prev[k];
    }
    try { win.close(); } catch (_) {}
  }
}

describe('Breeze v2.5.0 Security, Bug Fixes & Interop', () => {
  beforeEach(() => {
    Breeze._resetForTests();
  });

  describe('Security Hardening', () => {
    it('blocks HTML-entity-encoded and whitespace-obfuscated pseudo-protocol URLs', () => {
      assert.equal(Breeze.sanitizeUrl('&#106;avascript:alert(1)'), 'about:blank');
      assert.equal(Breeze.sanitizeUrl('java&#x09;script:alert(1)'), 'about:blank');
      assert.equal(Breeze.sanitizeUrl('javascript&colon;alert(1)'), 'about:blank');
      assert.equal(Breeze.sanitizeUrl('data:text/html,<script>alert(1)</script>'), 'about:blank');
      assert.equal(Breeze.sanitizeUrl('vbscript:msgbox(1)'), 'about:blank');
      assert.equal(Breeze.sanitizeUrl('https://example.com/docs?q=1#top'), 'https://example.com/docs?q=1#top');
      assert.equal(Breeze.sanitizeUrl('/docs/getting-started'), '/docs/getting-started');
    });

    it('sanitizes dangerous HTML tags and inline event attributes in SSR & DOM', () => {
      const cleaned = Breeze.sanitizeHtml(
        '<p class="ok">Hello</p><img src="x" onerror="alert(1)"><script>steal()</script><iframe srcdoc="<script>x</script>"></iframe>'
      );
      assert.ok(cleaned.includes('Hello'));
      assert.ok(!cleaned.includes('<script'));
      assert.ok(!cleaned.includes('onerror'));
      assert.ok(!cleaned.includes('<iframe'));
      assert.ok(!cleaned.includes('srcdoc'));

      // Verify DOM setSafeHTML inside happy-dom AND linkedom
      installHappyDom((win) => {
        const host = win.document.createElement('div');
        Breeze.setSafeHTML(host, '<b>Safe</b><script>bad()</script><a href="&#106;avascript:x" onclick="evil()">Link</a>');
        assert.ok(host.innerHTML.includes('Safe'));
        assert.ok(!host.innerHTML.includes('<script'));
        assert.ok(!host.innerHTML.includes('onclick'));
      });

      const { document: ldoc } = linkedomParse('<div id="host"></div>');
      const lhost = ldoc.getElementById('host');
      Breeze.setSafeHTML(lhost, '<span>Clean</span><script>evil()</script>');
      assert.ok(lhost.innerHTML.includes('Clean'));
      assert.ok(!lhost.innerHTML.includes('<script'));
    });

    it('blocks inline on* attrs, srcdoc, and script tags in DSL SSR & parser', () => {
      const ast = Breeze.parse('script "alert(1)"\ndiv "safe" [onclick="alert(1)", srcdoc="evil", href="&#106;avascript:x"]');
      const html = Breeze.renderToString(ast);
      assert.ok(!html.includes('<script'));
      assert.ok(!html.includes('onclick='));
      assert.ok(!html.includes('srcdoc='));
      assert.ok(!html.includes('javascript:'));
    });

    it('blocks prototype pollution across state paths, interpolation, and HTTP JSON', async () => {
      Breeze.setState('__proto__.polluted', true);
      Breeze.setState('constructor.prototype.polluted', true);
      Breeze.setState('user', { name: 'Ada' });
      assert.equal(({}).polluted, undefined);

      const ssrOut = Breeze.renderToString('p "{__proto__.toString}"\np "{user.name}"');
      assert.ok(!ssrOut.includes('function toString'));
      assert.ok(ssrOut.includes('Ada'));

      const api = BreezeHttp.createClient({
        fetch: async () => new Response('{"__proto__":{"polluted":true},"ok":1}', {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      });
      await assert.rejects(() => api.get('/proto'), (e) => e.code === 'PARSE');
      assert.equal(({}).polluted, undefined);
    });

    it('blocks script-protocol URLs in BreezeHttp client', async () => {
      const api = BreezeHttp.createClient({
        fetch: async () => new Response('{}', { status: 200 })
      });
      await assert.rejects(() => api.get('javascript:alert(1)'), (e) => e.code === 'SECURITY');
    });
  });

  describe('Critical Functional & Lifecycle Fixes', () => {
    it('fires @click handler inside @each only ONCE (no double-binding)', () => {
      installHappyDom((win) => {
        const root = win.document.createElement('div');
        win.document.body.appendChild(root);

        let clicks = 0;
        Breeze.method('hit', () => { clicks++; });
        Breeze.setState('rows', [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }]);
        Breeze.mount('@each r in rows [key=id]\n  div\n    button "{r.name}" [@click -> hit()]', root);

        const btns = root.querySelectorAll('button');
        assert.equal(btns.length, 2);
        btns[0].click();
        assert.equal(clicks, 1, '@click inside @each must invoke action exactly once');
      });
    });

    it('preserves child elements during text updates (updateBindings & compileRowPatcher)', () => {
      installHappyDom((win) => {
        const root = win.document.createElement('div');
        win.document.body.appendChild(root);
        Breeze.setState('heading', 'Initial');

        Breeze.mount('div #box "{heading}"\n  span.badge "NEW"', root);
        const box = root.querySelector('#box');
        assert.ok(box.querySelector('.badge'), 'child badge must render');

        Breeze.setState('heading', 'Updated');
        assert.ok(box.querySelector('.badge'), 'child badge must NOT be wiped on text state update');
        assert.equal(box.querySelector('.badge').textContent, 'NEW');
        assert.ok(box.textContent.includes('Updated'));
      });
    });

    it('Breeze.memo() propagates dispose() cleanly and stops recomputing', () => {
      const count = Breeze.signal(1);
      let evals = 0;
      const doubled = Breeze.memo(() => {
        evals++;
        return count.value * 2;
      });
      assert.equal(doubled.value, 2);
      assert.equal(evals, 1);

      doubled.dispose();
      count.value = 5;
      assert.equal(doubled.value, 2);
      assert.equal(evals, 1, 'disposed memo should not re-evaluate on source mutation');
    });

    it('syncs signals and computed dependencies on dotted State.set("user.name", ...)', () => {
      Breeze.setState('user', { name: 'Grace' });
      const nameSig = Breeze.state('user.name').signal;
      let upper = '';
      Breeze.computed('upperUser', ['user'], (u) => {
        upper = String(u && u.name || '').toUpperCase();
        return upper;
      });

      Breeze.setState('user.name', 'Linus');
      assert.equal(nameSig.peek(), 'Linus');
      assert.equal(Breeze.getState('upperUser'), 'LINUS');
    });

    it('supports [class:cls=key], [:attr=key], and event modifiers in SSR + DOM', () => {
      Breeze.setState('isActive', true);
      Breeze.setState('isBusy', true);
      Breeze.setState('submitted', 0);

      const tpl = 'button "Save" [class:active=isActive, :disabled=isBusy, @click.prevent -> save()]';
      const ssr = Breeze.renderToString(tpl);
      assert.ok(ssr.includes('active'), 'SSR should include conditional class');
      assert.ok(ssr.includes('disabled'), 'SSR should include dynamic boolean attribute');

      installHappyDom((win) => {
        const root = win.document.createElement('div');
        win.document.body.appendChild(root);

        let prevented = false;
        Breeze.method('save', (evt) => {
          prevented = Boolean(evt && evt.defaultPrevented);
        });
        Breeze.mount(tpl, root);

        const btn = root.querySelector('button');
        assert.ok(btn.classList.contains('active'));
        assert.equal(btn.disabled, true);

        Breeze.setState('isActive', false);
        Breeze.setState('isBusy', false);
        assert.equal(btn.classList.contains('active'), false);
        assert.equal(btn.disabled, false);

        const clickEvt = new win.Event('click', { bubbles: true, cancelable: true });
        btn.dispatchEvent(clickEvt);
        assert.equal(prevented, true, '@click.prevent must call preventDefault()');
      });
    });

    it('parses single-line @theme blocks and unmounts watchers cleanly', () => {
      const ast = Breeze.parse('@theme { primary: #0284c7; radius: 10px }');
      assert.equal(ast[0].type, 'theme');
      assert.equal(ast[0].props.primary, '#0284c7');
      assert.equal(ast[0].props.radius, '10px');

      installHappyDom((win) => {
        const root = win.document.createElement('div');
        win.document.body.appendChild(root);
        Breeze.setState('msg', 'one');
        Breeze.setState('show', true);
        Breeze.mount('p "{msg}"\n@if show\n  span "ok"', root);
        assert.ok(Array.isArray(root._bzCleanups) && root._bzCleanups.length > 0);
        assert.equal(Breeze.Renderer._bindings.msg.length, 1);

        Breeze.unmount(root);
        assert.equal(root.innerHTML, '');
        assert.equal(root._bzCleanups.length, 0);
        assert.equal(Breeze.Renderer._bindings.msg.length, 0);
      });
    });
  });

  describe('Dual Module Interop, Framework Adapters, Schemas & Web Components', () => {
    it('loads native ESM bundles (breeze.mjs + breeze-http.mjs) and CJS (breeze.cjs)', async () => {
      const esmCore = await import(pathToFileUrlIfNeeded(path.resolve(__dirname, '..', 'breeze.mjs')));
      const esmHttp = await import(pathToFileUrlIfNeeded(path.resolve(__dirname, '..', 'breeze-http.mjs')));
      const cjsCore = require('../breeze.cjs');

      assert.equal(typeof esmCore.signal, 'function');
      assert.equal(typeof esmCore.computed, 'function');
      assert.equal(typeof esmCore.renderToString, 'function');
      assert.equal(esmCore.Breeze.version, '2.5.0');
      assert.equal(typeof esmHttp.createClient, 'function');
      assert.equal(typeof cjsCore.Breeze.mount, 'function');
      assert.equal(typeof cjsCore.Breeze.http.get, 'function');
    });

    it('supports React 18/19 createRoot and Vue 3 adapters', () => {
      installHappyDom((win) => {
        let renderedProps = [];
        let unmountedReact = 0;

        globalThis.React = { createElement: (Comp, props) => ({ Comp, props }) };
        globalThis.ReactDOMClient = {
          createRoot() {
            return {
              render(el) { renderedProps.push(el.props); },
              unmount() { unmountedReact++; }
            };
          }
        };

        const host = win.document.createElement('div');
        const reactBridge = Breeze.adapt.mountReact(function Card() {}, host, { title: 'One' });
        reactBridge.update({ title: 'Two' });
        reactBridge.unmount();

        assert.deepEqual(renderedProps, [{ title: 'One' }, { title: 'Two' }]);
        assert.equal(unmountedReact, 1);

        let vueUnmounted = 0;
        let lastVueProps = null;
        globalThis.Vue = {
          reactive(obj) { return obj; },
          createApp(comp, rootProps) {
            return {
              mount() { lastVueProps = rootProps; },
              unmount() { vueUnmounted++; }
            };
          }
        };

        const vHost = win.document.createElement('div');
        const vueBridge = Breeze.adapt.mountVue({ name: 'Pill' }, vHost, { label: 'Alpha' });
        vueBridge.update({ label: 'Beta' });
        vueBridge.unmount();
        assert.equal(lastVueProps.label, 'Beta');
        assert.equal(vueUnmounted, 1);

        // Also verify framework-neutral Web Component adapter (Angular/Svelte/vanilla interop)
        Breeze.adapt.customElement('bz-interop-chip', 'span.chip "{label}"', { props: ['label'] });
        assert.ok(Breeze.adapt.list().some(item => item.tag === 'bz-interop-chip'));
      });
    });

    it('validates Valibot & Zod schemas and reactive Forms.createForm', async () => {
      const valiSchema = v.object({
        email: v.pipe(v.string(), v.email('Bad valibot email'))
      });
      const zodSchema = z.object({
        email: z.string().email('Bad zod email')
      });

      assert.equal(Breeze.forms.fromSchema(valiSchema, { email: 'nope' }).success, false);
      assert.equal(Breeze.forms.fromSchema(valiSchema, { email: 'a@b.co' }).success, true);
      assert.equal(Breeze.forms.fromSchema(zodSchema, { email: 'nope' }).success, false);
      assert.equal(Breeze.forms.fromSchema(zodSchema, { email: 'a@b.co' }).success, true);

      const form = Breeze.forms.createForm({ email: '' }, zodSchema);
      assert.equal(form.dirty.value, false);
      form.setField('email', 'invalid');
      assert.equal(form.dirty.value, true);
      assert.equal(form.isValid.value, false);
      form.setField('email', 'dev@breeze.dev');
      assert.equal(form.isValid.value, true);

      let submitted = null;
      const ok = await form.handleSubmit((vals) => { submitted = vals; });
      assert.equal(ok, true);
      assert.deepEqual(submitted, { email: 'dev@breeze.dev' });
    });
  });
});

function pathToFileUrlIfNeeded(p) {
  return require('node:url').pathToFileURL(p).href;
}
