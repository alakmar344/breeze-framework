import { LRUCache } from 'lru-cache';
import { safeDestr } from 'destr';
import {
  BreezeConfig,
  sanitizeUrl,
  isSafeTagName,
  isSafeAttrName,
  isUnsafeKeySegment,
  URL_ATTRS
} from './config.js';
import { Profiler } from './profiler.js';
import { lisKeepSet } from './reactive.js';
import { Parser } from './parser.js';
import {
  BZ_CLASS_MAP,
  BZ_BOOL_ATTRS,
  escHtmlFast,
  escAttrFast,
  bzTplText,
  bzModsHtml,
  readSafeProp
} from './row-compiler.js';
import { State, registerStateBindingHooks } from './state.js';
import { calculateVirtualWindow } from './virtual-list.js';
import { Router, registerRouteNodeRenderer } from './router.js';
import { Components, EventBus, Plugins } from './registries.js';
import { Refs, Directives } from './dx.js';

// ═══════════════════════════════════════════════════════════════════════
// RENDERER — Converts AST into DOM with Keyed LIS Reconciliation,
// Compiled Row Serializers/Patchers, and Safe Bindings
// ═══════════════════════════════════════════════════════════════════════

export const BZ_SEMANTIC_CLASS_MAP = {
  form: 'bz-form', input: 'bz-input', textarea: 'bz-textarea',
  select: 'bz-select', label: 'bz-label',
  table: 'bz-table', tbody: 'bz-tbody', tr: 'bz-tr', td: 'bz-td', th: 'bz-th',
  ul: 'bz-list', ol: 'bz-list'
};

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img',
  'input', 'link', 'meta', 'source', 'track', 'wbr'
]);

let _customMethodResolver = null;
export function registerMethodResolver(fn) {
  _customMethodResolver = typeof fn === 'function' ? fn : null;
}

function safeParseActionArg(raw) {
  const s = String(raw).trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  const first = s.charCodeAt(0);
  if (first === 123 || first === 91 || first === 34 || (first >= 48 && first <= 57) || first === 45) {
    try {
      const parsed = safeDestr(s);
      if (parsed !== s || first === 34 || first === 123 || first === 91) return parsed;
    } catch (_) {}
  }
  return s.replace(/^["']|["']$/g, '');
}

function registerRootCleanup(el, fn) {
  let cur = el;
  while (cur) {
    if (cur._bzCleanups) {
      cur._bzCleanups.push(fn);
      return;
    }
    cur = cur.parentNode;
  }
  if (Renderer._root && Renderer._root._bzCleanups) {
    Renderer._root._bzCleanups.push(fn);
  }
}

export const Renderer = {
  _bindings: Object.create(null), // stateKey -> [{ el, textNode, template, store }]
  _root: null,
  _tplCache: new LRUCache({ max: 2000 }),

  render(ast, root, options = {}) {
    const t0 = (typeof performance !== 'undefined') ? performance.now() : 0;
    if (root && Array.isArray(root._bzCleanups)) {
      this.cleanupRoot(root);
    }
    this._root = root;
    const store = (options && options.store) || State;
    if (root) {
      root._bzStore = store;
      root._bzCleanups = [];
      root.innerHTML = '';
    }
    if (!options || !options.preserveGlobalBindings) {
      if (store === State) {
        this._bindings = Object.create(null);
      }
    }
    this.renderChildrenWithChains(ast, root, store);
    if (t0) Profiler.recordRender(performance.now() - t0);
  },

  cleanupRoot(root) {
    if (!root) return;
    if (Array.isArray(root._bzCleanups)) {
      for (let i = 0; i < root._bzCleanups.length; i++) {
        try { root._bzCleanups[i](); } catch (_) {}
      }
      root._bzCleanups = [];
    }
    // Prune any text bindings pointing inside this root
    const hasContains = typeof root.contains === 'function';
    for (const key in this._bindings) {
      const list = this._bindings[key];
      if (!list || !list.length) continue;
      this._bindings[key] = list.filter(b => {
        if (!b || !b.el) return false;
        if (b.el.isConnected === false) return false;
        if (hasContains && (b.el === root || root.contains(b.el))) return false;
        return true;
      });
    }
  },

  renderChildrenWithChains(children, parentEl, store) {
    if (!children) return;
    const s = store || (parentEl && parentEl._bzStore) || State;
    for (let idx = 0; idx < children.length; idx++) {
      const node = children[idx];
      if (!node) continue;
      if (node.type === 'elif' || node.type === 'else') {
        const el = this.renderNode(node, null, s);
        if (el && parentEl) parentEl.appendChild(el);
        continue;
      }
      if (node.type === 'if') {
        const chain = { siblings: children, index: idx, consumed: 0 };
        const el = this.renderNode(node, chain, s);
        if (el && parentEl) parentEl.appendChild(el);
        if (chain.consumed) idx += chain.consumed;
        continue;
      }
      const el = this.renderNode(node, null, s);
      if (el && parentEl) parentEl.appendChild(el);
    }
  },

  renderNode(node, chain, store) {
    if (!node) return null;
    const s = store || (this._root && this._root._bzStore) || State;
    let resEl = null;
    switch (node.type) {
      case 'theme':     this.applyTheme(node.props); return null;
      case 'seo':       this.applySEO(node.props); return null;
      case 'schema':    this.applySchema(node.props); return null;
      case 'aeo':       this.applyAEO(node.props); return null;
      case 'geo':       this.applyGEO(node.props); return null;
      case 'app':       if (typeof document !== 'undefined') document.title = node.text || 'Breeze App'; return null;
      case 'state':     s.set(node.key, node.value); return null;
      case 'style':     this.injectStyle(node.text); return null;
      case 'def':       return null;
      case 'component': resEl = this.renderComponent(node, s); break;
      case 'nav':       resEl = this.renderNav(node, s); break;
      case 'section':   resEl = this.renderSection(node, s); break;
      case 'footer':    resEl = this.renderFooter(node, s); break;
      case 'header':    resEl = this.renderHeader(node, s); break;
      case 'main':      resEl = this.renderMain(node, s); break;
      case 'link':      resEl = this.renderLink(node, s); break;
      case 'card':      resEl = this.renderCard(node, s); break;
      case 'button':    resEl = this.renderButton(node, s); break;
      case 'each':         resEl = this.renderEach(node, s); break;
      case 'virtual-each': resEl = this.renderVirtualEach(node, s); break;
      case 'if':        resEl = this.renderIfChain(node, chain, s); break;
      case 'elif':
        resEl = this.renderIfChain({ type: 'if', conditionKey: node.conditionKey, negate: node.negate, children: node.children }, null, s);
        break;
      case 'else':
        resEl = this.renderElseBlock(node, s);
        break;
      case 'error':     resEl = this.renderError(node, s); break;
      case 'slot':      return null;
      case 'portal':    resEl = this.renderPortal(node, s); break;
      default:
        if (/^[a-zA-Z][\w-]*$/.test(node.type)) resEl = this.renderElement(node, s);
        break;
    }
    if (resEl && typeof resEl === 'object') {
      resEl._bzStore = s;
    }
    return resEl;
  },

  renderError(node, store) {
    if (typeof document === 'undefined') return null;
    const s = store || (this._root && this._root._bzStore) || State;
    const div = document.createElement('div');
    div.className = 'bz-alert bz-alert-danger';
    div.setAttribute('role', 'alert');
    div._bzStore = s;
    if (node.text) this.setTextWithBindings(div, node.text, s);
    (node.children || []).forEach(child => {
      const el = this.renderNode(child, null, s);
      if (el) div.appendChild(el);
    });
    Profiler.recordDomOp('create');
    return div;
  },

  renderElseBlock(node, store) {
    if (typeof document === 'undefined') return null;
    const s = store || (this._root && this._root._bzStore) || State;
    const wrap = document.createElement('div');
    wrap.className = 'bz-if bz-else';
    wrap._bzStore = s;
    this.renderChildrenWithChains(node.children || [], wrap, s);
    return wrap;
  },

  renderPortal(node, store) {
    if (typeof document === 'undefined') return null;
    const s = store || (this._root && this._root._bzStore) || State;
    const anchor = document.createComment('bz-portal');
    const target = typeof node.target === 'string'
      ? document.querySelector(node.target)
      : (typeof HTMLElement !== 'undefined' && node.target instanceof HTMLElement ? node.target : document.body);
    const kids = node.children || [];
    const mountedNodes = [];
    const timer = setTimeout(() => {
      const host = (typeof node.target === 'string' ? document.querySelector(node.target) : null) || target || document.body;
      if (!host) return;
      kids.forEach(child => {
        try {
          const el = this.renderNode(child, null, s);
          if (el) {
            mountedNodes.push(el);
            host.appendChild(el);
          }
        } catch (_) {}
      });
    }, 0);
    registerRootCleanup(this._root, () => {
      clearTimeout(timer);
      mountedNodes.forEach(n => { try { if (n.parentNode) n.parentNode.removeChild(n); } catch (_) {} });
    });
    return anchor;
  },

  // ── Theme & Meta ──────────────────────────────────────────────────────

  applyTheme(props) {
    if (!props || typeof document === 'undefined') return;
    const cssVarMap = {
      primary: '--bz-primary', secondary: '--bz-secondary', accent: '--bz-accent',
      bg: '--bz-bg', text: '--bz-text', radius: '--bz-radius', font: '--bz-font',
      border: '--bz-border', muted: '--bz-muted',
      success: '--bz-success', warning: '--bz-warning', danger: '--bz-danger', info: '--bz-info'
    };
    const style = document.documentElement.style;
    Object.keys(props).forEach(k => {
      if (isUnsafeKeySegment(k)) return;
      style.setProperty(cssVarMap[k] || `--bz-${k.replace(/[^a-zA-Z0-9_-]/g, '')}`, String(props[k]));
    });
  },

  injectStyle(css) {
    if (!css || typeof document === 'undefined') return;
    const s = document.createElement('style');
    s.textContent = css;
    document.head.appendChild(s);
  },

  applySEO(props) {
    if (!props || typeof document === 'undefined') return;
    if (props.title) document.title = String(props.title);

    const setMeta = (attrName, attrVal, content) => {
      if (!content) return;
      let el = null;
      const metas = document.head ? document.head.querySelectorAll('meta') : [];
      for (let i = 0; i < metas.length; i++) {
        if (metas[i].getAttribute(attrName) === attrVal) { el = metas[i]; break; }
      }
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrVal);
        document.head.appendChild(el);
      }
      el.setAttribute('content', String(content));
    };

    setMeta('name', 'description', props.description);
    setMeta('name', 'keywords', props.keywords);
    setMeta('name', 'author', props.author);
    setMeta('name', 'robots', props.robots || 'index, follow');

    if (props.canonical) {
      const safeCanon = sanitizeUrl(String(props.canonical));
      if (safeCanon && safeCanon !== 'about:blank') {
        let canon = document.querySelector('link[rel="canonical"]');
        if (!canon) {
          canon = document.createElement('link');
          canon.setAttribute('rel', 'canonical');
          document.head.appendChild(canon);
        }
        canon.setAttribute('href', safeCanon);
      }
    }

    const ogImg = props.image || props.ogImage;
    const safeOgImg = ogImg ? sanitizeUrl(String(ogImg)) : '';
    setMeta('property', 'og:title', props.ogTitle || props.title);
    setMeta('property', 'og:description', props.ogDescription || props.description);
    if (safeOgImg && safeOgImg !== 'about:blank') setMeta('property', 'og:image', safeOgImg);
    setMeta('property', 'og:url', props.canonical || props.ogUrl);
    setMeta('property', 'og:type', props.type || 'website');

    const twImg = props.image || props.twitterImage;
    const safeTwImg = twImg ? sanitizeUrl(String(twImg)) : '';
    setMeta('name', 'twitter:card', props.twitterCard || 'summary_large_image');
    setMeta('name', 'twitter:title', props.twitterTitle || props.title);
    setMeta('name', 'twitter:description', props.twitterDescription || props.description);
    if (safeTwImg && safeTwImg !== 'about:blank') setMeta('name', 'twitter:image', safeTwImg);
  },

  applySchema(props) {
    if (!props || typeof document === 'undefined') return;
    let script = document.querySelector('script[data-breeze-schema]');
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-breeze-schema', '');
      document.head.appendChild(script);
    }
    const schemaData = Object.assign({
      '@context': 'https://schema.org',
      '@type': props.type || 'WebSite'
    }, props);
    script.textContent = JSON.stringify(schemaData, null, 2);
  },

  applyAEO(props) {
    if (!props || typeof document === 'undefined') return;
    const setMeta = (name, val) => {
      if (!val) return;
      let el = null;
      const metas = document.head ? document.head.querySelectorAll('meta') : [];
      for (let i = 0; i < metas.length; i++) {
        if (metas[i].getAttribute('name') === name) { el = metas[i]; break; }
      }
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('name', name);
        document.head.appendChild(el);
      }
      el.setAttribute('content', String(val));
    };
    setMeta('ai:summary', props.summary);
    setMeta('ai:key_points', props.topics || props.keyPoints);

    if (props.speakable) {
      const selectors = Array.isArray(props.speakable)
        ? props.speakable
        : String(props.speakable).split(',').map(s => s.trim());
      this.applySchema({
        type: 'WebPage',
        speakable: {
          '@type': 'SpeakableSpecification',
          cssSelector: selectors
        }
      });
    }
  },

  applyGEO(props) {
    if (!props || typeof document === 'undefined') return;
    const setMeta = (name, val) => {
      if (!val) return;
      let el = null;
      const metas = document.head ? document.head.querySelectorAll('meta') : [];
      for (let i = 0; i < metas.length; i++) {
        if (metas[i].getAttribute('name') === name) { el = metas[i]; break; }
      }
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('name', name);
        document.head.appendChild(el);
      }
      el.setAttribute('content', String(val));
    };
    setMeta('geo:entities', props.entities);
    setMeta('geo:facts', props.facts);
  },

  // ── Components ────────────────────────────────────────────────────────

  renderComponent(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const def = Parser._components[node.name] || Components.get(node.name);
    if (!def) {
      return this.renderElement(node, s);
    }

    const container = document.createElement('div');
    container.className = `bz-component bz-${node.name.toLowerCase()}`;
    container._bzStore = s;
    if (node.id) container.id = node.id;
    this.applyModifiers(container, node.modifiers || []);

    const props = Object.create(null);
    const params = def.params || [];
    const args = node.args || [];
    const positional = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const eq = a.indexOf('=');
      if (eq > 0 && /^[A-Za-z_]\w*$/.test(a.slice(0, eq).trim())) {
        const k = a.slice(0, eq).trim();
        if (!isUnsafeKeySegment(k)) props[k] = safeParseActionArg(a.slice(eq + 1));
      } else {
        positional.push(safeParseActionArg(a));
      }
    }
    params.forEach((p, idx) => {
      if (!isUnsafeKeySegment(p) && !(p in props) && idx < positional.length) props[p] = positional[idx];
    });
    if (params.length && !isUnsafeKeySegment(params[0]) && !(params[0] in props) && node.text != null) {
      props[params[0]] = node.text;
    }

    if (typeof def.render === 'function') {
      const res = def.render({ props, children: node.children });
      if (typeof HTMLElement !== 'undefined' && res instanceof HTMLElement) {
        res._bzStore = s;
        container.appendChild(res);
      } else if (res && typeof res === 'object' && res.nodeType === 1) {
        res._bzStore = s;
        container.appendChild(res);
      }
      return container;
    }

    const rep = (str) => {
      if (typeof str !== 'string' || str.indexOf('{') === -1) return str;
      const tpl = Parser.compileTemplate(str);
      if (tpl.static) return str;
      let out = tpl.parts[0];
      for (let i = 0; i < tpl.keys.length; i++) {
        const k = tpl.keys[i];
        out += (k in props ? String(props[k]) : `{${k}}`) + tpl.parts[i + 1];
      }
      return out;
    };

    const interpNode = (n) => {
      if (!n) return n;
      const c = Object.assign({}, n);
      if (typeof c.text === 'string') c.text = rep(c.text);
      if (typeof c.target === 'string') c.target = rep(c.target);
      if (typeof c.conditionKey === 'string') c.conditionKey = rep(c.conditionKey);
      if (typeof c.listKey === 'string') c.listKey = rep(c.listKey);
      if (Array.isArray(c.args)) c.args = c.args.map(rep);
      if (Array.isArray(c.modifiers)) c.modifiers = c.modifiers.map(rep);
      if (Array.isArray(c.children)) c.children = c.children.map(interpNode);
      return c;
    };

    if (def.children) {
      const expanded = [];
      for (let i = 0; i < def.children.length; i++) {
        const child = def.children[i];
        if (child.type === 'slot') {
          (node.children || []).forEach(sc => expanded.push(sc));
        } else {
          expanded.push(interpNode(child));
        }
      }
      this.renderChildrenWithChains(expanded, container, s);
    }
    return container;
  },

  // ── Layout elements ───────────────────────────────────────────────────

  renderNav(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const nav = document.createElement('nav');
    nav.className = 'bz-nav';
    nav._bzStore = s;
    if (node.id) nav.id = node.id;
    this.applyModifiers(nav, node.modifiers || []);

    const brand = document.createElement('div');
    brand.className = 'bz-nav-brand';
    brand._bzStore = s;
    if (node.text) this.setTextWithBindings(brand, node.text, s);
    nav.appendChild(brand);

    const links = document.createElement('div');
    links.className = 'bz-nav-links';
    links._bzStore = s;
    this.renderChildrenWithChains(node.children || [], links, s);
    nav.appendChild(links);

    const hamburger = document.createElement('button');
    hamburger.type = 'button';
    hamburger.className = 'bz-nav-hamburger';
    hamburger.setAttribute('aria-label', 'Toggle navigation');
    hamburger.setAttribute('aria-expanded', 'false');
    hamburger.appendChild(document.createElement('span'));
    hamburger.appendChild(document.createElement('span'));
    hamburger.appendChild(document.createElement('span'));
    hamburger.addEventListener('click', () => {
      const open = nav.classList.toggle('bz-nav-open');
      hamburger.setAttribute('aria-expanded', String(open));
    });
    nav.appendChild(hamburger);
    Profiler.recordDomOp('create');
    return nav;
  },

  renderSection(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const section = document.createElement('section');
    section.className = 'bz-section';
    section._bzStore = s;
    if (node.id) section.id = node.id;
    this.applyModifiers(section, node.modifiers || []);
    this.renderChildrenWithChains(node.children || [], section, s);
    Profiler.recordDomOp('create');
    return section;
  },

  renderFooter(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const footer = document.createElement('footer');
    footer.className = 'bz-footer';
    footer._bzStore = s;
    if (node.id) footer.id = node.id;
    this.applyModifiers(footer, node.modifiers || []);
    this.renderChildrenWithChains(node.children || [], footer, s);
    Profiler.recordDomOp('create');
    return footer;
  },

  renderHeader(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const header = document.createElement('header');
    header.className = 'bz-header';
    header._bzStore = s;
    if (node.id) header.id = node.id;
    this.applyModifiers(header, node.modifiers || []);
    this.renderChildrenWithChains(node.children || [], header, s);
    Profiler.recordDomOp('create');
    return header;
  },

  renderMain(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const main = document.createElement('main');
    main.className = 'bz-main';
    main._bzStore = s;
    if (node.id) main.id = node.id;
    this.applyModifiers(main, node.modifiers || []);
    this.renderChildrenWithChains(node.children || [], main, s);
    Profiler.recordDomOp('create');
    return main;
  },

  renderLink(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const a = document.createElement('a');
    a.className = 'bz-nav-link';
    a._bzStore = s;
    if (node.id) a.id = node.id;
    if (node.text) this.setTextWithBindings(a, node.text, s);
    this.applyModifiers(a, node.modifiers || []);

    if (node.target) {
      const rawT = String(node.target);
      const t = rawT.startsWith('#') || rawT.startsWith('/') || rawT.startsWith('http') ? rawT : '#' + rawT;
      const safeHref = sanitizeUrl(t);
      a.href = safeHref;
      a.addEventListener('click', e => {
        if (safeHref.startsWith('#') || safeHref.startsWith('/')) {
          e.preventDefault();
          Router.navigate(safeHref);
        }
      });
    }
    Profiler.recordDomOp('create');
    return a;
  },

  renderCard(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const div = document.createElement('div');
    div.className = 'bz-card';
    div._bzStore = s;
    if (node.id) div.id = node.id;
    this.applyModifiers(div, node.modifiers || []);
    if (node.text) this.setTextWithBindings(div, node.text, s);
    this.renderChildrenWithChains(node.children || [], div, s);
    Profiler.recordDomOp('create');
    return div;
  },

  renderButton(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const btn = document.createElement('button');
    btn.className = 'bz-btn';
    btn._bzStore = s;
    if (node.id) btn.id = node.id;
    if (node.text) this.setTextWithBindings(btn, node.text, s);
    this.applyModifiers(btn, node.modifiers || []);
    if (!btn.hasAttribute('type')) btn.setAttribute('type', 'button');
    this.renderChildrenWithChains(node.children || [], btn, s);
    Profiler.recordDomOp('create');
    return btn;
  },

  renderElement(node, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const rawTag = node.tag || node.type || 'div';
    const tag = isSafeTagName(rawTag) ? rawTag : 'div';
    const el = document.createElement(tag);
    el._bzStore = s;
    if (node.id) el.id = node.id;

    const semanticClass = BZ_SEMANTIC_CLASS_MAP[tag];
    if (semanticClass) el.classList.add(semanticClass);

    if (node.text != null) this.setTextWithBindings(el, node.text, s);
    this.applyModifiers(el, node.modifiers || []);
    this.renderChildrenWithChains(node.children || [], el, s);
    Profiler.recordDomOp('create');
    return el;
  },

  // ── High-Performance Keyed List Reconciliation Engine ─────────────────

  renderEach(node, parentStore) {
    const store = parentStore || (this._root && this._root._bzStore) || State;
    const isTable = (node.children && node.children.length === 1 && (node.children[0].tag === 'tr' || node.children[0].type === 'tr'));
    const container = document.createElement(isTable ? 'tbody' : 'div');
    container.className = 'bz-each';
    container._bzStore = store;
    if (node.id) container.id = node.id;
    if (node.modifiers) this.applyModifiers(container, node.modifiers);

    const itemVar = node.itemVar;
    const listKey = node.listKey;
    const keyProp = node.keyProp || 'id';

    let renderedRecords = [];
    let recordMap = new Map();

    // Delegated click handler ONLY fires for elements without a direct listener (_bzDirectClick)
    container.addEventListener('click', (e) => {
      let cur = e.target;
      while (cur && cur !== container) {
        if (cur._bzAction && !cur._bzDirectClick) {
          Renderer.executeAction(cur._bzAction, e, cur);
          return;
        }
        cur = cur.parentElement;
      }
    });

    const getList = () => {
      const v = store.getPath(listKey);
      return Array.isArray(v) ? v : (v || []);
    };
    const baseWatchKey = String(listKey).split('.')[0];
    const keyOf = (item, i) => (typeof item === 'object' && item !== null && item[keyProp] !== undefined)
      ? item[keyProp]
      : i;
    const staticTemplate = () => {
      if (node._bzStatic === undefined) {
        try { node._bzStatic = Renderer.isStaticRowTemplate(node.children, itemVar); }
        catch (_) { node._bzStatic = false; }
      }
      return node._bzStatic;
    };
    const usesIndex = () => {
      if (node._bzUsesIndex === undefined) {
        node._bzUsesIndex = Renderer.rowTemplateUsesIndex(node.children, itemVar);
      }
      return node._bzUsesIndex;
    };

    const reconcile = () => {
      Profiler.recordKeyedDiff();
      const items = getList();
      if (!Array.isArray(items) || items.length === 0) {
        container.textContent = '';
        renderedRecords = [];
        recordMap.clear();
        return;
      }

      // Fast-path 1: Initial Render
      if (renderedRecords.length === 0) {
        if (staticTemplate()) {
          const { html, keys, rootTag } = Renderer.renderRowsHtml(node.children, itemVar, items, 0, keyProp);
          if (isTable && rootTag === 'tr') {
            container.innerHTML = html;
          } else {
            const frag = Renderer.parseRowHtml(html, rootTag);
            container.appendChild(frag);
          }
          const nextRecords = new Array(items.length);
          let cur = container.firstElementChild;
          for (let i = 0; i < items.length; i++) {
            const key = keys[i];
            const rec = { key, el: cur, item: items[i], index: i, oldIndex: -1 };
            if (cur) {
              cur._bzItemKey = key;
              cur._bzStore = store;
              cur = cur.nextElementSibling;
            }
            nextRecords[i] = rec;
            recordMap.set(key, rec);
          }
          renderedRecords = nextRecords;
          Profiler.recordDomOp('create');
          return;
        }
        const frag = document.createDocumentFragment();
        const nextRecords = new Array(items.length);
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const key = keyOf(item, i);
          const rowEl = Renderer.renderItemChildren(node.children, itemVar, item, i, keyProp, key, store);
          if (rowEl) {
            frag.appendChild(rowEl);
            const rec = { key, el: rowEl, item, index: i, oldIndex: -1 };
            nextRecords[i] = rec;
            recordMap.set(key, rec);
          }
        }
        container.appendChild(frag);
        renderedRecords = nextRecords.filter(Boolean);
        return;
      }

      // Tail fast-path for static templates ONLY when prefix keys AND item refs match
      let htmlTail = null;
      if (renderedRecords.length > 0 && renderedRecords.length < items.length && staticTemplate()) {
        let prefix = true;
        for (let i = 0; i < renderedRecords.length; i++) {
          if (keyOf(items[i], i) !== renderedRecords[i].key || items[i] !== renderedRecords[i].item) {
            prefix = false;
            break;
          }
        }
        if (prefix) htmlTail = { start: renderedRecords.length };
      }

      if (htmlTail) {
        const tailStart = htmlTail.start;
        const tailItems = items.slice(tailStart);
        const built = Renderer.renderRowsHtml(node.children, itemVar, tailItems, tailStart, keyProp);
        const lastEl = container.lastElementChild;
        if (container.insertAdjacentHTML) {
          container.insertAdjacentHTML('beforeend', built.html);
        } else {
          const frag = Renderer.parseRowHtml(built.html, built.rootTag);
          container.appendChild(frag);
        }
        let cur = lastEl ? lastEl.nextElementSibling : container.firstElementChild;
        for (let i = 0; i < tailItems.length; i++) {
          const item = tailItems[i];
          const key = built.keys[i];
          const rec = { key, el: cur, item, index: tailStart + i, oldIndex: -1 };
          if (cur) {
            cur._bzItemKey = key;
            cur._bzStore = store;
            cur = cur.nextElementSibling;
          }
          renderedRecords.push(rec);
          recordMap.set(key, rec);
        }
        Profiler.recordDomOp('create');
        return;
      }

      // Fast-path: In-place update when list length and all keys are identical
      if (renderedRecords.length === items.length && items.length > 0) {
        let keysMatch = true;
        for (let i = 0; i < items.length; i++) {
          if (renderedRecords[i].key !== keyOf(items[i], i)) {
            keysMatch = false;
            break;
          }
        }
        if (keysMatch) {
          const idxNeeded = usesIndex();
          for (let i = 0; i < items.length; i++) {
            const rec = renderedRecords[i];
            const item = items[i];
            if (rec.item !== item || (idxNeeded && rec.index !== i)) {
              const patched = Renderer.updateItemDOM(rec.el, node.children, itemVar, item, i, store);
              if (!patched) {
                const rowEl = Renderer.renderItemChildren(node.children, itemVar, item, i, keyProp, rec.key, store);
                if (rec.el && rec.el.parentNode === container) {
                  container.replaceChild(rowEl, rec.el);
                  Profiler.recordDomOp('remove');
                  Profiler.recordDomOp('create');
                }
                rec.el = rowEl;
              }
              rec.item = item;
              rec.index = i;
            }
          }
          return;
        }
      }

      // General Keyed Reconciliation
      const nextRecords = new Array(items.length);
      const nextKeyMap = new Map();
      const seenKeys = new Set();
      const idxNeeded = usesIndex();

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const key = keyOf(item, i);
        if (seenKeys.has(key) && BreezeConfig.warn && typeof console !== 'undefined' && console.warn) {
          console.warn(`[Breeze] Duplicate key "${key}" in list "${listKey}" — keys must be unique. Later rows win.`);
        }
        seenKeys.add(key);
        const existing = recordMap.get(key);
        if (existing && !nextKeyMap.has(key)) {
          const oldIndex = existing.index;
          if (existing.item !== item || (idxNeeded && oldIndex !== i)) {
            const patched = Renderer.updateItemDOM(existing.el, node.children, itemVar, item, i, store);
            if (!patched) {
              const rowEl = Renderer.renderItemChildren(node.children, itemVar, item, i, keyProp, key, store);
              if (existing.el && existing.el.parentNode === container) {
                container.replaceChild(rowEl, existing.el);
                Profiler.recordDomOp('remove');
                Profiler.recordDomOp('create');
              }
              existing.el = rowEl;
            }
            existing.item = item;
          }
          existing.index = i;
          existing.oldIndex = oldIndex;
          nextRecords[i] = existing;
        } else {
          const rowEl = Renderer.renderItemChildren(node.children, itemVar, item, i, keyProp, key, store);
          const rec = { key, el: rowEl, item, index: i, oldIndex: -1 };
          nextRecords[i] = rec;
        }
        nextKeyMap.set(key, nextRecords[i]);
      }

      for (let i = 0; i < renderedRecords.length; i++) {
        const rec = renderedRecords[i];
        if (!nextKeyMap.has(rec.key)) {
          if (rec.el && rec.el.parentNode === container) {
            container.removeChild(rec.el);
            Profiler.recordDomOp('remove');
          }
        }
      }

      let isPrefix = renderedRecords.length > 0 && renderedRecords.length < nextRecords.length;
      if (isPrefix) {
        for (let i = 0; i < renderedRecords.length; i++) {
          if (!nextRecords[i] || nextRecords[i].key !== renderedRecords[i].key) { isPrefix = false; break; }
        }
      }
      if (isPrefix) {
        const frag = document.createDocumentFragment();
        for (let i = renderedRecords.length; i < nextRecords.length; i++) {
          const rec = nextRecords[i];
          if (rec && rec.el && rec.el.parentNode !== container) frag.appendChild(rec.el);
        }
        container.appendChild(frag);
      } else {
        let orderMaintained = true;
        let lastOldIdx = -1;
        for (let i = 0; i < nextRecords.length; i++) {
          const rec = nextRecords[i];
          if (!rec || !rec.el || rec.el.parentNode !== container) {
            orderMaintained = false;
            break;
          }
          const oldIdx = (rec.oldIndex !== undefined && rec.oldIndex !== -1) ? rec.oldIndex : -1;
          if (oldIdx === -1 || oldIdx < lastOldIdx) {
            orderMaintained = false;
            break;
          }
          lastOldIdx = oldIdx;
        }

        if (!orderMaintained) {
          let swap1 = -1, swap2 = -1, isSwap = false;
          if (renderedRecords.length === nextRecords.length) {
            isSwap = true;
            for (let i = 0; i < nextRecords.length; i++) {
              if (renderedRecords[i].key !== nextRecords[i].key) {
                if (swap1 === -1) swap1 = i;
                else if (swap2 === -1) {
                  swap2 = i;
                  if (renderedRecords[swap1].key !== nextRecords[swap2].key ||
                      renderedRecords[swap2].key !== nextRecords[swap1].key) {
                    isSwap = false;
                    break;
                  }
                } else {
                  isSwap = false;
                  break;
                }
              }
            }
          }

          if (isSwap && swap1 !== -1 && swap2 !== -1) {
            const el1 = renderedRecords[swap1].el;
            const el2 = renderedRecords[swap2].el;
            if (el1 && el2 && el1.parentNode === container && el2.parentNode === container) {
              const s1 = el1.nextSibling;
              const s2 = el2.nextSibling;
              if (s1 === el2) {
                container.insertBefore(el2, el1);
              } else if (s2 === el1) {
                container.insertBefore(el1, el2);
              } else {
                container.insertBefore(el2, s1);
                container.insertBefore(el1, s2);
              }
              Profiler.recordDomOp('move');
              Profiler.recordDomOp('move');
            }
          } else {
            const posOfEl = new Map();
            let pi = 0;
            for (let n = container.firstElementChild; n; n = n.nextElementSibling) {
              posOfEl.set(n, pi++);
            }
            const positions = new Array(nextRecords.length);
            for (let i = 0; i < nextRecords.length; i++) {
              const rec = nextRecords[i];
              if (!rec || !rec.el || rec.el.parentNode !== container) { positions[i] = -1; continue; }
              const p = posOfEl.get(rec.el);
              positions[i] = (p === undefined) ? -1 : p;
            }
            const keep = lisKeepSet(positions);
            let anchor = null;
            for (let i = nextRecords.length - 1; i >= 0; i--) {
              const rec = nextRecords[i];
              if (!rec || !rec.el) continue;
              if (keep.has(i) && rec.el.parentNode === container) {
                anchor = rec.el;
                continue;
              }
              if (rec.el.parentNode !== container || rec.el !== anchor) {
                try {
                  container.insertBefore(rec.el, anchor);
                  Profiler.recordDomOp('move');
                } catch (_) {}
              }
              anchor = rec.el;
            }
          }
        }
      }

      renderedRecords = nextRecords.filter(rec => rec && rec.el);
      recordMap = nextKeyMap;
    };

    reconcile();
    const unwatch = store.watch(baseWatchKey, () => {
      if (container.isConnected === false) {
        unwatch();
        renderedRecords = [];
        recordMap.clear();
        return;
      }
      reconcile();
    });
    registerRootCleanup(this._root, () => {
      unwatch();
      renderedRecords = [];
      recordMap.clear();
    });
    return container;
  },

  renderVirtualEach(node, parentStore) {
    if (typeof document === 'undefined') return null;

    const store = parentStore || (this._root && this._root._bzStore) || State;
    const container = document.createElement('div');
    container.className = 'bz-each bz-virtual-each';
    container._bzStore = store;
    if (node.id) container.id = node.id;
    if (node.modifiers) {
      const domMods = node.modifiers.filter(m => !m.startsWith('height=') && !m.startsWith('overscan=') && !m.startsWith('containerHeight=') && !m.startsWith('key='));
      if (domMods.length > 0) this.applyModifiers(container, domMods);
    }

    container.style.position = 'relative';
    container.style.overflowY = 'auto';
    if (node.containerHeight) {
      container.style.height = `${node.containerHeight}px`;
    }

    const phantom = document.createElement('div');
    phantom.className = 'bz-virtual-phantom';
    phantom.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:0px;pointer-events:none;z-index:-1;visibility:hidden;';
    container.appendChild(phantom);

    const content = document.createElement('div');
    content.className = 'bz-virtual-content';
    content.style.cssText = 'position:absolute;top:0;left:0;width:100%;transform:translateY(0px);will-change:transform;';
    container.appendChild(content);

    const itemVar = node.itemVar;
    const listKey = node.listKey;
    const keyProp = node.keyProp || 'id';
    const itemHeight = node.itemHeight || 40;
    const overscan = node.overscan !== undefined ? node.overscan : 3;

    container.addEventListener('click', (e) => {
      let cur = e.target;
      while (cur && cur !== container) {
        if (cur._bzAction && !cur._bzDirectClick) {
          Renderer.executeAction(cur._bzAction, e, cur);
          return;
        }
        cur = cur.parentElement;
      }
    });

    const getList = () => {
      const v = store.getPath(listKey);
      return Array.isArray(v) ? v : (v || []);
    };
    const baseWatchKey = String(listKey).split('.')[0];
    const staticTemplate = () => {
      if (node._bzStatic === undefined) {
        try { node._bzStatic = Renderer.isStaticRowTemplate(node.children, itemVar); }
        catch (_) { node._bzStatic = false; }
      }
      return node._bzStatic;
    };

    let lastStart = -1;
    let lastEnd = -1;
    let lastTotal = -1;

    const renderSlice = (force) => {
      Profiler.recordKeyedDiff();
      const items = getList();
      const totalCount = Array.isArray(items) ? items.length : 0;
      const scrollTop = container.scrollTop || 0;
      const viewportHeight = container.clientHeight || node.containerHeight || 400;

      const win = calculateVirtualWindow({
        scrollTop,
        viewportHeight,
        totalCount,
        itemHeight,
        overscan
      });

      if (!force && win.startIndex === lastStart && win.endIndex === lastEnd && totalCount === lastTotal) {
        return;
      }

      lastStart = win.startIndex;
      lastEnd = win.endIndex;
      lastTotal = totalCount;

      phantom.style.height = `${win.totalHeight}px`;
      content.style.transform = `translateY(${win.offsetY}px)`;

      if (totalCount === 0 || win.visibleCount === 0) {
        content.textContent = '';
        return;
      }

      const slice = items.slice(win.startIndex, win.endIndex);

      if (staticTemplate()) {
        const { html } = Renderer.renderRowsHtml(node.children, itemVar, slice, win.startIndex, keyProp);
        content.innerHTML = html;
        Profiler.recordDomOp('create');
      } else {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < slice.length; i++) {
          const globalIdx = win.startIndex + i;
          const rowEl = Renderer.renderItemChildren(node.children, itemVar, slice[i], globalIdx, keyProp, undefined, store);
          if (rowEl) frag.appendChild(rowEl);
        }
        content.textContent = '';
        content.appendChild(frag);
        Profiler.recordDomOp('create');
      }
    };

    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        const raf = (typeof requestAnimationFrame !== 'undefined') ? requestAnimationFrame : (cb => setTimeout(cb, 16));
        raf(() => {
          ticking = false;
          renderSlice(false);
        });
      }
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    renderSlice(true);

    const unwatch = store.watch(baseWatchKey, () => {
      if (container.isConnected === false) {
        unwatch();
        return;
      }
      renderSlice(true);
    });
    registerRootCleanup(this._root, () => {
      unwatch();
      container.removeEventListener('scroll', onScroll);
    });

    container._bzVirtual = {
      renderSlice: () => renderSlice(true),
      getWindow: () => calculateVirtualWindow({
        scrollTop: container.scrollTop || 0,
        viewportHeight: container.clientHeight || node.containerHeight || 400,
        totalCount: (getList() || []).length,
        itemHeight,
        overscan
      })
    };

    return container;
  },

  renderItemChildren(children, itemVar, item, index, keyProp, key, store) {
    if (!children || children.length === 0) return null;
    const s = store || (this._root && this._root._bzStore) || State;
    const tagKey = (key !== undefined) ? key : ((typeof item === 'object' && item !== null) ? item[keyProp || 'id'] ?? index : index);
    if (children.length === 1) {
      const itemNode = this.interpolateItemNode(children[0], itemVar, item, index);
      const el = this.renderNode(itemNode, null, s);
      if (el) {
        el._bzItemKey = tagKey;
        el._bzStore = s;
        try { el.dataset.bzKey = String(tagKey); } catch (_) {}
      }
      return el;
    }
    const wrap = document.createElement('div');
    try { wrap.dataset.bzKey = String(tagKey); } catch (_) {}
    wrap._bzItemKey = tagKey;
    wrap._bzStore = s;
    children.forEach(child => {
      const itemNode = this.interpolateItemNode(child, itemVar, item, index);
      const el = this.renderNode(itemNode, null, s);
      if (el) wrap.appendChild(el);
    });
    return wrap;
  },

  setActiveKey(container, key, activeClass) {
    if (!container) return false;
    activeClass = activeClass || 'danger';
    try {
      const prev = container.querySelector(`.${activeClass}[data-bz-key]`);
      if (prev) prev.classList.remove(activeClass);
      const next = container.querySelector(`[data-bz-key="${CSS.escape(String(key))}"]`);
      if (next) {
        next.classList.add(activeClass);
        return true;
      }
    } catch (_) {}
    try {
      const kids = container.children;
      for (let i = 0; i < kids.length; i++) {
        const el = kids[i];
        if (el.classList) el.classList.remove(activeClass);
        if (String(el._bzItemKey) === String(key) || (el.dataset && String(el.dataset.bzKey) === String(key))) {
          el.classList.add(activeClass);
          return true;
        }
      }
    } catch (_) {}
    return false;
  },

  // ── Static-row HTML fast path ─────────────────────────────────────────

  _NON_STATIC_TYPES: new Set([
    'slot', 'error', 'each', 'virtual-each', 'if', 'elif', 'else', 'component', 'def',
    'portal', 'link', 'style', 'theme', 'seo', 'schema', 'aeo', 'geo',
    'app', 'state', 'nav', 'section', 'footer', 'header', 'main'
  ]),

  _rowTokensStatic(str, itemVar) {
    if (!str || typeof str !== 'string' || str.indexOf('{') === -1) return true;
    const re = /\{([\w.$-]+)\}/g;
    let m;
    while ((m = re.exec(str)) !== null) {
      const key = m[1];
      if (key !== itemVar && key !== `${itemVar}.index` && !key.startsWith(itemVar + '.')) {
        return false;
      }
    }
    return true;
  },

  _nodeStatic(node, itemVar) {
    if (!node) return true;
    if (this._NON_STATIC_TYPES.has(node.type)) return false;
    if (!isSafeTagName(node.tag || node.type) && node.type !== 'card' && node.type !== 'button') return false;
    if (node.id) return false;
    const mods = node.modifiers || [];
    for (let i = 0; i < mods.length; i++) {
      const mod = String(mods[i]).trim();
      if (!mod) continue;
      if (mod[0] === '@' || mod[0] === ':' || mod.startsWith('bind=') || mod.startsWith('bind:value=') || mod.startsWith('ref=') || mod.startsWith('class:')) return false;
      if (mod.includes('=')) {
        const attr = mod.slice(0, mod.indexOf('=')).trim();
        if (attr && Directives.get(attr)) return false;
        if (attr !== 'class' && !isSafeAttrName(attr)) return false;
      }
    }
    if (!this._rowTokensStatic(node.text, itemVar)) return false;
    for (let i = 0; i < mods.length; i++) {
      if (!this._rowTokensStatic(mods[i], itemVar)) return false;
    }
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) {
      if (!this._nodeStatic(kids[i], itemVar)) return false;
    }
    return true;
  },

  rowTemplateUsesIndex(children, itemVar) {
    if (!children || !children.length) return false;
    const targetToken = `${itemVar}.index`;
    const checkNode = (node) => {
      if (!node) return false;
      if (typeof node.text === 'string' && node.text.includes(targetToken)) return true;
      if (Array.isArray(node.modifiers)) {
        for (let i = 0; i < node.modifiers.length; i++) {
          if (String(node.modifiers[i]).includes(targetToken)) return true;
        }
      }
      if (Array.isArray(node.children)) {
        for (let i = 0; i < node.children.length; i++) {
          if (checkNode(node.children[i])) return true;
        }
      }
      return false;
    };
    for (let i = 0; i < children.length; i++) {
      if (checkNode(children[i])) return true;
    }
    return false;
  },

  isStaticRowTemplate(children, itemVar) {
    if (!children || !children.length) return false;
    if (children.length === 1 && children[0]) {
      const rt = String(children[0].tag || children[0].type || '').toLowerCase();
      if (rt === 'colgroup' || rt === 'caption' || rt === 'col') return false;
    }
    for (let i = 0; i < children.length; i++) {
      if (!this._nodeStatic(children[i], itemVar)) return false;
    }
    return true;
  },

  itemNodeToHtml(node, itemVar, item, index, rowKey) {
    if (!node) return '';
    const isObj = typeof item === 'object' && item !== null;
    const keyAttr = (rowKey !== null && rowKey !== undefined) ? ` data-bz-key="${escAttrFast(String(rowKey))}"` : '';
    const renderKids = (kids) => {
      let h = '';
      for (let i = 0; i < (kids || []).length; i++) {
        h += this.itemNodeToHtml(kids[i], itemVar, item, index, null);
      }
      return h;
    };
    if (node.type === 'card' || node.type === 'button') {
      const isCard = node.type === 'card';
      const parts = bzModsHtml(node.modifiers, itemVar, item, isObj, index);
      const idAttr = node.id ? ` id="${escAttrFast(node.id)}"` : '';
      const openTag = isCard ? 'div' : 'button';
      const base = isCard ? 'bz-card' : 'bz-btn';
      return `<${openTag}${idAttr}${keyAttr} class="${escAttrFast(base + (parts[0] ? ' ' + parts[0] : ''))}"${parts[1]}>${bzTplText(node.text, itemVar, item, isObj, index)}${renderKids(node.children)}</${openTag}>`;
    }
    const rawTag = node.tag || node.type || 'div';
    const tag = isSafeTagName(rawTag) ? rawTag : 'div';
    const parts = bzModsHtml(node.modifiers, itemVar, item, isObj, index);
    const idAttr = node.id ? ` id="${escAttrFast(node.id)}"` : '';
    const semanticClass = BZ_SEMANTIC_CLASS_MAP[tag];
    const clsVal = semanticClass ? semanticClass + (parts[0] ? ' ' + parts[0] : '') : parts[0];
    const clsAttr = clsVal ? ` class="${escAttrFast(clsVal)}"` : '';
    if (VOID_TAGS.has(tag)) return `<${tag}${idAttr}${keyAttr}${clsAttr}${parts[1]}>`;
    return `<${tag}${idAttr}${keyAttr}${clsAttr}${parts[1]}>${bzTplText(node.text, itemVar, item, isObj, index)}${renderKids(node.children)}</${tag}>`;
  },

  compileRowSerializer(children, itemVar, keyProp, options = {}) {
    const withKeys = options.withKeys !== false;
    const chunks = [''];
    const getters = [];

    function addChunk(str) {
      if (!str) return;
      chunks[chunks.length - 1] += str;
    }
    function addGetter(fn) {
      getters.push(fn);
      chunks.push('');
    }

    function compileGetterFn(rawStr, escapeFn, isUrl) {
      if (rawStr == null || rawStr === '') return null;
      const re = /\{([\w.$-]+)\}/g;
      const parts = [];
      const tokenGetters = [];
      let lastIdx = 0;
      let m;
      while ((m = re.exec(rawStr)) !== null) {
        parts.push(rawStr.slice(lastIdx, m.index));
        const key = m[1];
        if (key === `${itemVar}.index`) {
          tokenGetters.push((item, i) => String(i));
        } else if (key === itemVar) {
          tokenGetters.push((item) => {
            if (typeof item === 'object' && item !== null) {
              try { return JSON.stringify(item); } catch (_) { return String(item); }
            }
            return item != null ? String(item) : '';
          });
        } else if (key.startsWith(itemVar + '.')) {
          const prop = key.slice(itemVar.length + 1);
          if (isUnsafeKeySegment(prop)) {
            tokenGetters.push(() => '');
          } else {
            tokenGetters.push((item) => {
              const v = readSafeProp(item, prop);
              return v !== undefined && v !== null ? String(v) : '';
            });
          }
        } else {
          tokenGetters.push(() => {
            const v = State.getPath(key);
            return v != null ? String(v) : '';
          });
        }
        lastIdx = m.lastIndex;
      }
      parts.push(rawStr.slice(lastIdx));

      if (tokenGetters.length === 0) return null;
      return (item, idx) => {
        let s = parts[0];
        for (let g = 0; g < tokenGetters.length; g++) {
          s += tokenGetters[g](item, idx) + parts[g + 1];
        }
        if (isUrl) s = sanitizeUrl(s);
        return escapeFn ? escapeFn(s) : s;
      };
    }

    function compileText(text) {
      if (text == null || text === '') return;
      if (typeof text !== 'string') {
        addChunk(escHtmlFast(text));
        return;
      }
      if (text.indexOf('{') === -1) {
        addChunk(escHtmlFast(text));
        return;
      }
      const re = /\{([\w.$-]+)\}/g;
      let lastIdx = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m.index > lastIdx) {
          addChunk(escHtmlFast(text.slice(lastIdx, m.index)));
        }
        const key = m[1];
        if (key === `${itemVar}.index`) {
          addGetter((item, i) => String(i));
        } else if (key === itemVar) {
          addGetter((item) => {
            if (typeof item === 'object' && item !== null) {
              try { return escHtmlFast(JSON.stringify(item)); } catch (_) { return String(item); }
            }
            return escHtmlFast(item);
          });
        } else if (key.startsWith(itemVar + '.')) {
          const prop = key.slice(itemVar.length + 1);
          if (isUnsafeKeySegment(prop)) {
            addGetter(() => '');
          } else {
            addGetter((item) => {
              const v = readSafeProp(item, prop);
              return v !== undefined && v !== null ? escHtmlFast(v) : '';
            });
          }
        } else {
          addGetter(() => {
            const v = State.getPath(key);
            return v != null ? escHtmlFast(v) : '';
          });
        }
        lastIdx = re.lastIndex;
      }
      if (lastIdx < text.length) {
        addChunk(escHtmlFast(text.slice(lastIdx)));
      }
    }

    function compileNode(node, isRoot) {
      if (!node) return;
      const rawTag = node.tag || node.type || 'div';
      let tag = isSafeTagName(rawTag) ? rawTag : 'div';
      let baseClass;
      if (node.type === 'card') {
        tag = 'div';
        baseClass = 'bz-card';
      } else if (node.type === 'button') {
        tag = 'button';
        baseClass = 'bz-btn';
      } else {
        baseClass = BZ_SEMANTIC_CLASS_MAP[tag] || '';
      }

      addChunk('<' + tag);

      if (isRoot && withKeys) {
        addChunk(' data-bz-key="');
        addGetter((item, i, key) => escAttrFast(String(key !== undefined ? key : (item != null && item[keyProp] !== undefined ? item[keyProp] : i))));
        addChunk('"');
      }

      if (node.id) {
        addChunk(` id="${escAttrFast(node.id)}"`);
      }

      let staticClasses = baseClass;
      const dynamicClassGetters = [];
      const staticAttrs = [];
      const dynamicAttrs = [];
      const mods = node.modifiers || [];

      for (let i = 0; i < mods.length; i++) {
        const raw = mods[i];
        if (raw == null) continue;
        const mod = String(raw).trim();
        if (!mod || mod[0] === '@' || mod[0] === ':' || mod.startsWith('bind=') || mod.startsWith('bind:value=') || mod.startsWith('ref=') || mod.startsWith('class:')) continue;
        const eq = mod.indexOf('=');
        if (eq !== -1) {
          const attr = mod.slice(0, eq).trim();
          const rawVal = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
          if (attr === 'class') {
            if (rawVal.indexOf('{') !== -1) {
              const dg = compileGetterFn(rawVal, escAttrFast, false);
              if (dg) dynamicClassGetters.push(dg);
            } else {
              staticClasses += (staticClasses ? ' ' : '') + rawVal;
            }
            continue;
          }
          if (!isSafeAttrName(attr)) continue;
          const isUrl = URL_ATTRS.has(attr.toLowerCase());
          if (rawVal.indexOf('{') !== -1) {
            const dg = compileGetterFn(rawVal, escAttrFast, isUrl);
            if (dg) dynamicAttrs.push({ attr, getter: dg });
          } else {
            const finalVal = isUrl ? sanitizeUrl(rawVal) : rawVal;
            staticAttrs.push(` ${attr}="${escAttrFast(finalVal)}"`);
          }
          continue;
        }
        if (BZ_BOOL_ATTRS.has(mod)) {
          staticAttrs.push(` ${mod}=""`);
          continue;
        }
        const cls = BZ_CLASS_MAP[mod] || `bz-${mod}`;
        staticClasses += (staticClasses ? ' ' : '') + cls;
      }

      if (staticClasses || dynamicClassGetters.length > 0) {
        addChunk(' class="');
        if (staticClasses) addChunk(escAttrFast(staticClasses));
        for (let d = 0; d < dynamicClassGetters.length; d++) {
          if (staticClasses || d > 0) addChunk(' ');
          addGetter(dynamicClassGetters[d]);
        }
        addChunk('"');
      }
      if (staticAttrs.length > 0) {
        addChunk(staticAttrs.join(''));
      }
      for (let d = 0; d < dynamicAttrs.length; d++) {
        addChunk(` ${dynamicAttrs[d].attr}="`);
        addGetter(dynamicAttrs[d].getter);
        addChunk('"');
      }

      if (VOID_TAGS.has(tag)) {
        addChunk('>');
        return;
      }
      addChunk('>');

      compileText(node.text);

      if (node.children && node.children.length > 0) {
        for (let c = 0; c < node.children.length; c++) {
          compileNode(node.children[c], false);
        }
      }

      addChunk(`</${tag}>`);
    }

    const multi = children.length > 1;
    if (!multi) {
      compileNode(children[0], true);
    } else {
      if (withKeys) {
        addChunk('<div data-bz-key="');
        addGetter((item, i, key) => escAttrFast(String(key !== undefined ? key : (item != null && item[keyProp] !== undefined ? item[keyProp] : i))));
        addChunk('">');
      } else {
        addChunk('<div>');
      }
      for (let c = 0; c < children.length; c++) {
        compileNode(children[c], false);
      }
      addChunk('</div>');
    }

    const rootTag = !multi && children[0]
      ? String(children[0].tag || children[0].type || 'div').toLowerCase()
      : 'div';

    const numGetters = getters.length;
    let renderFn;
    if (numGetters === 0) {
      const c0 = chunks[0];
      renderFn = function (items) {
        let out = '';
        for (let i = 0; i < items.length; i++) out += c0;
        return out;
      };
    } else if (numGetters === 1) {
      const c0 = chunks[0], c1 = chunks[1], g0 = getters[0];
      renderFn = function (items, startIdx, keys) {
        let out = '';
        for (let i = 0; i < items.length; i++) {
          out += c0 + g0(items[i], startIdx + i, keys[i]) + c1;
        }
        return out;
      };
    } else if (numGetters === 2) {
      const c0 = chunks[0], c1 = chunks[1], c2 = chunks[2], g0 = getters[0], g1 = getters[1];
      renderFn = function (items, startIdx, keys) {
        let out = '';
        for (let i = 0; i < items.length; i++) {
          const item = items[i], idx = startIdx + i, k = keys[i];
          out += c0 + g0(item, idx, k) + c1 + g1(item, idx, k) + c2;
        }
        return out;
      };
    } else if (numGetters === 3) {
      const c0 = chunks[0], c1 = chunks[1], c2 = chunks[2], c3 = chunks[3];
      const g0 = getters[0], g1 = getters[1], g2 = getters[2];
      renderFn = function (items, startIdx, keys) {
        let out = '';
        for (let i = 0; i < items.length; i++) {
          const item = items[i], idx = startIdx + i, k = keys[i];
          out += c0 + g0(item, idx, k) + c1 + g1(item, idx, k) + c2 + g2(item, idx, k) + c3;
        }
        return out;
      };
    } else if (numGetters === 4) {
      const c0 = chunks[0], c1 = chunks[1], c2 = chunks[2], c3 = chunks[3], c4 = chunks[4];
      const g0 = getters[0], g1 = getters[1], g2 = getters[2], g3 = getters[3];
      renderFn = function (items, startIdx, keys) {
        let out = '';
        for (let i = 0; i < items.length; i++) {
          const item = items[i], idx = startIdx + i, k = keys[i];
          out += c0 + g0(item, idx, k) + c1 + g1(item, idx, k) + c2 + g2(item, idx, k) + c3 + g3(item, idx, k) + c4;
        }
        return out;
      };
    } else if (numGetters === 5) {
      const c0 = chunks[0], c1 = chunks[1], c2 = chunks[2], c3 = chunks[3], c4 = chunks[4], c5 = chunks[5];
      const g0 = getters[0], g1 = getters[1], g2 = getters[2], g3 = getters[3], g4 = getters[4];
      renderFn = function (items, startIdx, keys) {
        let out = '';
        for (let i = 0; i < items.length; i++) {
          const item = items[i], idx = startIdx + i, k = keys[i];
          out += c0 + g0(item, idx, k) + c1 + g1(item, idx, k) + c2 + g2(item, idx, k) + c3 + g3(item, idx, k) + c4 + g4(item, idx, k) + c5;
        }
        return out;
      };
    } else {
      renderFn = function (items, startIdx, keys) {
        let out = '';
        for (let i = 0; i < items.length; i++) {
          const item = items[i], idx = startIdx + i, k = keys[i];
          for (let g = 0; g < numGetters; g++) {
            out += chunks[g] + getters[g](item, idx, k);
          }
          out += chunks[numGetters];
        }
        return out;
      };
    }

    return {
      rootTag,
      render(items, startIdx = 0) {
        const len = items.length;
        const keys = new Array(len);
        for (let i = 0; i < len; i++) {
          const item = items[i];
          keys[i] = (typeof item === 'object' && item !== null && item[keyProp] !== undefined)
            ? item[keyProp]
            : startIdx + i;
        }
        const html = renderFn(items, startIdx, keys);
        return { html, keys, rootTag };
      }
    };
  },

  renderRowsHtml(children, itemVar, items, startIdx, keyProp) {
    if (!children || !children.length) return { html: '', keys: [], rootTag: 'div' };
    const serializer = children._bzSerializer || (children._bzSerializer = this.compileRowSerializer(children, itemVar, keyProp));
    return serializer.render(items, startIdx);
  },

  parseRowHtml(html, rootTag) {
    const tag = String(rootTag || 'div').toLowerCase();
    let host;
    if (tag === 'tr') {
      host = document.createElement('tbody');
      host.innerHTML = html;
    } else if (tag === 'td' || tag === 'th') {
      host = document.createElement('tr');
      host.innerHTML = html;
    } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      host = document.createElement('table');
      host.innerHTML = html;
    } else {
      host = document.createElement('template');
      host.innerHTML = html;
      return host.content;
    }
    const frag = document.createDocumentFragment();
    while (host.firstChild) frag.appendChild(host.firstChild);
    return frag;
  },

  compileRowPatcher(children, itemVar) {
    if (!children || !children.length) return null;
    const patches = [];

    function compileGetter(rawStr) {
      if (rawStr == null || rawStr === '') return () => '';
      if (typeof rawStr !== 'string' || rawStr.indexOf('{') === -1) {
        const s = String(rawStr);
        return () => s;
      }
      const re = /\{([\w.$-]+)\}/g;
      const chunks = [];
      const getters = [];
      let lastIdx = 0;
      let m;
      while ((m = re.exec(rawStr)) !== null) {
        chunks.push(m.index > lastIdx ? rawStr.slice(lastIdx, m.index) : '');
        const key = m[1];
        if (key === `${itemVar}.index`) {
          getters.push((item, i) => String(i));
        } else if (key === itemVar) {
          getters.push((item) => (typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item)));
        } else if (key.startsWith(itemVar + '.')) {
          const prop = key.slice(itemVar.length + 1);
          if (isUnsafeKeySegment(prop)) {
            getters.push(() => '');
          } else {
            getters.push((item) => {
              const v = readSafeProp(item, prop);
              return v !== undefined && v !== null ? String(v) : '';
            });
          }
        } else {
          getters.push(() => {
            const v = State.getPath(key);
            return v != null ? String(v) : '';
          });
        }
        lastIdx = re.lastIndex;
      }
      chunks.push(lastIdx < rawStr.length ? rawStr.slice(lastIdx) : '');

      const numGetters = getters.length;
      if (numGetters === 1 && chunks[0] === '' && chunks[1] === '') return getters[0];
      if (numGetters === 1) {
        const c0 = chunks[0], c1 = chunks[1], g0 = getters[0];
        return (item, idx) => c0 + g0(item, idx) + c1;
      }
      if (numGetters === 2) {
        const c0 = chunks[0], c1 = chunks[1], c2 = chunks[2], g0 = getters[0], g1 = getters[1];
        return (item, idx) => c0 + g0(item, idx) + c1 + g1(item, idx) + c2;
      }
      if (numGetters === 3) {
        const c0 = chunks[0], c1 = chunks[1], c2 = chunks[2], c3 = chunks[3], g0 = getters[0], g1 = getters[1], g2 = getters[2];
        return (item, idx) => c0 + g0(item, idx) + c1 + g1(item, idx) + c2 + g2(item, idx) + c3;
      }
      return (item, idx) => {
        let res = chunks[0];
        for (let g = 0; g < numGetters; g++) res += getters[g](item, idx) + chunks[g + 1];
        return res;
      };
    }

    function getNodeBaseClass(node) {
      if (!node) return '';
      let baseClass = '';
      if (node.type === 'card') baseClass = 'bz-card';
      else if (node.type === 'button') baseClass = 'bz-btn';

      const mods = node.modifiers || [];
      for (let i = 0; i < mods.length; i++) {
        const raw = mods[i];
        if (raw == null) continue;
        const mod = String(raw).trim();
        if (!mod || mod[0] === '@' || mod[0] === ':' || mod.startsWith('bind=') || mod.startsWith('bind:value=') || mod.startsWith('ref=') || mod.startsWith('class:')) continue;
        const eq = mod.indexOf('=');
        if (eq !== -1) {
          const attr = mod.slice(0, eq).trim();
          if (attr === 'class') {
            const cv = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
            if (cv.indexOf('{') === -1) {
              baseClass += (baseClass ? ' ' : '') + cv;
            }
          }
          continue;
        }
        if (BZ_BOOL_ATTRS.has(mod)) continue;
        const cls = BZ_CLASS_MAP[mod] || `bz-${mod}`;
        baseClass += (baseClass ? ' ' : '') + cls;
      }
      return baseClass;
    }

    function analyze(node, path) {
      if (!node) return;
      if (node.text != null && typeof node.text === 'string' && node.text.indexOf('{') !== -1) {
        patches.push({
          path: path.slice(),
          type: 'text',
          getter: compileGetter(node.text)
        });
      }

      if (Array.isArray(node.modifiers)) {
        const baseClass = getNodeBaseClass(node);
        for (let m = 0; m < node.modifiers.length; m++) {
          const mod = String(node.modifiers[m]);
          if (mod.indexOf('{') !== -1 && mod.includes('=')) {
            const eq = mod.indexOf('=');
            const attr = mod.slice(0, eq).trim();
            if (attr !== 'class' && !isSafeAttrName(attr)) continue;
            const rawVal = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
            patches.push({
              path: path.slice(),
              type: attr === 'class' ? 'class' : 'attr',
              attrName: attr,
              isUrl: URL_ATTRS.has(attr.toLowerCase()),
              baseClass: attr === 'class' ? baseClass : '',
              getter: compileGetter(rawVal)
            });
          }
        }
      }

      if (node.children && node.children.length > 0) {
        for (let c = 0; c < node.children.length; c++) {
          path.push(c);
          analyze(node.children[c], path);
          path.pop();
        }
      }
    }

    const multi = children.length > 1;
    if (!multi) {
      analyze(children[0], []);
    } else {
      for (let c = 0; c < children.length; c++) {
        analyze(children[c], [c]);
      }
    }

    return function patch(rootEl, item, index) {
      if (!rootEl) return false;
      let targets = rootEl._bzPatchTargets;
      if (!targets || targets.length !== patches.length) {
        targets = new Array(patches.length);
        for (let i = 0; i < patches.length; i++) {
          const p = patches[i];
          let target = rootEl;
          const pPath = p.path;
          for (let k = 0; k < pPath.length; k++) {
            if (!target || !target.children) { target = null; break; }
            target = target.children[pPath[k]];
          }
          if (!target) return false;
          let textNode = null;
          if (p.type === 'text') {
            if (target.firstChild && target.firstChild.nodeType === 3) {
              textNode = target.firstChild;
            }
          }
          targets[i] = { target, textNode };
        }
        rootEl._bzPatchTargets = targets;
      }

      for (let i = 0; i < patches.length; i++) {
        const p = patches[i];
        const tInfo = targets[i];
        const target = tInfo.target;
        if (!target) return false;

        let nextVal = p.getter(item, index);
        if (p.type === 'text') {
          if (tInfo.textNode) {
            if (tInfo.textNode.nodeValue !== nextVal) {
              tInfo.textNode.nodeValue = nextVal;
              Profiler.recordDomOp('text');
            }
          } else if (target.firstChild && target.firstChild.nodeType === 3) {
            tInfo.textNode = target.firstChild;
            if (tInfo.textNode.nodeValue !== nextVal) {
              tInfo.textNode.nodeValue = nextVal;
              Profiler.recordDomOp('text');
            }
          } else if (!target.children || target.children.length === 0) {
            target.textContent = nextVal;
            if (target.firstChild && target.firstChild.nodeType === 3) {
              tInfo.textNode = target.firstChild;
            }
            Profiler.recordDomOp('text');
          } else if (typeof document !== 'undefined' && target.insertBefore) {
            // Preserve child elements: prepend dedicated text node rather than clobbering children
            const tn = document.createTextNode(nextVal);
            target.insertBefore(tn, target.firstChild);
            tInfo.textNode = tn;
            Profiler.recordDomOp('text');
          }
        } else if (p.type === 'class') {
          const dynamicClass = nextVal ? nextVal.trim() : '';
          const fullClass = p.baseClass
            ? (dynamicClass ? p.baseClass + ' ' + dynamicClass : p.baseClass)
            : dynamicClass;
          if (target.className !== fullClass) {
            target.className = fullClass;
            Profiler.recordDomOp('attr');
          }
        } else if (p.type === 'attr') {
          if (p.isUrl) nextVal = sanitizeUrl(nextVal);
          if (p.attrName === 'style' && target.style) {
            if (target.style.cssText !== nextVal) {
              target.style.cssText = nextVal;
              Profiler.recordDomOp('attr');
            }
          } else if (target.getAttribute && target.getAttribute(p.attrName) !== nextVal) {
            target.setAttribute(p.attrName, nextVal);
            Profiler.recordDomOp('attr');
          }
        }
      }
      return true;
    };
  },

  patchNodeDOM(el, node, itemVar, item, index) {
    if (!el || !node) return false;
    const interpolated = this.interpolateItemNode(node, itemVar, item, index);
    const expectedTag = (interpolated.tag || interpolated.type || '').toLowerCase();
    const actualTag = (el.tagName || '').toLowerCase();
    if (expectedTag && actualTag && expectedTag !== actualTag &&
        !['component', 'def', 'if', 'elif', 'else', 'each', 'virtual-each'].includes(interpolated.type)) {
      return false;
    }
    if (interpolated.text != null) {
      if (el.firstChild && el.firstChild.nodeType === 3) {
        if (el.firstChild.nodeValue !== interpolated.text) {
          el.firstChild.nodeValue = interpolated.text;
          Profiler.recordDomOp('text');
        }
      } else if (!el.children || el.children.length === 0) {
        if (el.textContent !== interpolated.text) {
          el.textContent = interpolated.text;
          Profiler.recordDomOp('text');
        }
      }
    }
    if (Array.isArray(interpolated.modifiers)) {
      this.applyModifiers(el, interpolated.modifiers);
    }
    if (node.children && node.children.length > 0) {
      const elKids = el.children;
      if (!elKids || elKids.length !== node.children.length) return false;
      for (let c = 0; c < node.children.length; c++) {
        if (!this.patchNodeDOM(elKids[c], node.children[c], itemVar, item, index)) {
          return false;
        }
      }
    }
    return true;
  },

  updateItemDOM(el, children, itemVar, item, index) {
    if (!el || !children || !children.length) return false;

    if (this.isStaticRowTemplate(children, itemVar)) {
      if (!children._bzPatcher) {
        children._bzPatcher = this.compileRowPatcher(children, itemVar);
      }
      if (children._bzPatcher) {
        const success = children._bzPatcher(el, item, index);
        if (success) return true;
      }
    }

    if (children.length === 1) {
      return this.patchNodeDOM(el, children[0], itemVar, item, index);
    } else {
      const elKids = (el.classList && el.classList.contains('bz-each')) ? el.children : (el.children && el.children.length === children.length ? el.children : []);
      if (!elKids || elKids.length !== children.length) return false;
      for (let c = 0; c < children.length; c++) {
        if (!this.patchNodeDOM(elKids[c], children[c], itemVar, item, index)) {
          return false;
        }
      }
      return true;
    }
  },

  interpolateItemNode(node, itemVar, item, index, extraProps) {
    if (!node) return null;
    const clone = Object.assign({}, node);
    const isObj = typeof item === 'object' && item !== null;
    let itemStr = null;
    const getItemStr = () => {
      if (itemStr === null) itemStr = isObj ? JSON.stringify(item) : String(item);
      return itemStr;
    };

    const getTpl = (s) => {
      let t = this._tplCache.get(s);
      if (!t) {
        t = Parser.compileTemplate(s);
        this._tplCache.set(s, t);
      }
      return t;
    };

    const replaceTokens = (str) => {
      if (!str || typeof str !== 'string' || str.indexOf('{') === -1) return str;
      const tpl = getTpl(str);
      if (tpl.static) return str;
      return Parser.renderCompiled(tpl, (key) => {
        if (key === `${itemVar}.index`) return String(index);
        if (key === itemVar) return getItemStr();
        if (key.startsWith(itemVar + '.')) {
          const prop = key.slice(itemVar.length + 1);
          if (isUnsafeKeySegment(prop)) return '';
          if (isObj) {
            const val = readSafeProp(item, prop);
            if (val !== undefined && val !== null) return String(val);
          }
          return '';
        }
        if (extraProps && !isUnsafeKeySegment(key) && Object.prototype.hasOwnProperty.call(extraProps, key)) {
          return String(extraProps[key]);
        }
        return `{${key}}`;
      });
    };

    if (typeof clone.text === 'string') clone.text = replaceTokens(clone.text);
    if (Array.isArray(clone.modifiers)) clone.modifiers = clone.modifiers.map(m => replaceTokens(m));
    if (Array.isArray(clone.children)) clone.children = clone.children.map(c => this.interpolateItemNode(c, itemVar, item, index, extraProps));
    return clone;
  },

  // ── Conditionals: @if, @elif, @else ───────────────────────────────────

  evalCondition(node, store) {
    const s = store || State;
    const val = s.getPath(node.conditionKey);
    let truthy = Boolean(val);
    if (node.negate) truthy = !truthy;
    return truthy;
  },

  renderIf(node, store) {
    return this.renderIfChain(node, null, store);
  },

  renderIfChain(node, chain, store) {
    const s = store || (this._root && this._root._bzStore) || State;
    const container = document.createElement('div');
    container.className = 'bz-if';
    container._bzStore = s;

    const branches = [{ node, kind: 'if' }];
    let elseNode = null;
    if (chain && Array.isArray(chain.siblings) && typeof chain.index === 'number') {
      for (let k = chain.index + 1; k < chain.siblings.length; k++) {
        const sib = chain.siblings[k];
        if (sib.type === 'elif') branches.push({ node: sib, kind: 'elif' });
        else if (sib.type === 'else') { elseNode = sib; break; }
        else break;
      }
    }
    if (chain) chain.consumed = branches.length - 1 + (elseNode ? 1 : 0);

    const watchedKeys = new Set();
    branches.forEach(b => watchedKeys.add(String(b.node.conditionKey).split('.')[0]));

    const update = () => {
      container.innerHTML = '';
      let matched = false;
      for (let b = 0; b < branches.length; b++) {
        if (this.evalCondition(branches[b].node, s)) {
          this.renderChildrenWithChains(branches[b].node.children || [], container, s);
          matched = true;
          break;
        }
      }
      if (!matched && elseNode) {
        this.renderChildrenWithChains(elseNode.children || [], container, s);
        matched = true;
      }
      container.style.display = matched ? '' : 'none';
    };

    update();
    watchedKeys.forEach(k => {
      const unwatch = s.watch(k, () => {
        if (container.isConnected === false) {
          unwatch();
          return;
        }
        update();
      });
      registerRootCleanup(this._root, unwatch);
    });
    return container;
  },

  // ── Reactive text binding ─────────────────────────────────────────────

  setTextWithBindings(el, text, store) {
    if (text == null) return;
    const str = String(text);
    const s = store || (el && el._bzStore) || (this._root && this._root._bzStore) || State;
    if (str.indexOf('{') === -1) {
      el.textContent = str;
      return;
    }
    const tpl = Parser.compileTemplate(str);
    if (tpl.static) {
      el.textContent = str;
      return;
    }

    const resolved = this.resolveBindings(str, s);
    let textNode;
    if (typeof document !== 'undefined' && typeof document.createTextNode === 'function') {
      textNode = document.createTextNode(resolved);
      el.appendChild(textNode);
    } else {
      el.textContent = resolved;
      textNode = el.firstChild || null;
    }

    const seenTopKeys = new Set();
    for (let i = 0; i < tpl.keys.length; i++) {
      const key = tpl.keys[i].split('.')[0];
      if (isUnsafeKeySegment(key) || seenTopKeys.has(key)) continue;
      seenTopKeys.add(key);
      if (!this._bindings[key]) this._bindings[key] = [];
      this._bindings[key].push({ el, textNode, template: str, store: s });
    }
  },

  resolveBindings(tplStr, store) {
    if (!tplStr) return '';
    const s = store || State;
    const tpl = Parser.compileTemplate(tplStr);
    if (tpl.static) return tplStr;
    let out = tpl.parts[0];
    for (let i = 0; i < tpl.keys.length; i++) {
      const k = tpl.keys[i];
      const v = s.getPath(k);
      out += (v !== undefined && v !== null ? String(v) : '') + tpl.parts[i + 1];
    }
    return out;
  },

  updateBindings(key, value, targetStore) {
    const list = this._bindings[key];
    if (!list || !list.length) return;
    const alive = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || !b.el || b.el.isConnected === false) continue;
      if (targetStore && b.store && b.store !== targetStore) {
        alive.push(b);
        continue;
      }
      const newText = this.resolveBindings(b.template, b.store);
      if (b.textNode) {
        if (b.textNode.nodeValue !== newText) {
          b.textNode.nodeValue = newText;
          Profiler.recordDomOp('text');
        }
      } else if (b.el.firstChild && b.el.firstChild.nodeType === 3) {
        b.textNode = b.el.firstChild;
        if (b.textNode.nodeValue !== newText) {
          b.textNode.nodeValue = newText;
          Profiler.recordDomOp('text');
        }
      } else if (!b.el.children || b.el.children.length === 0) {
        b.el.textContent = newText;
        Profiler.recordDomOp('text');
      }
      alive.push(b);
    }
    this._bindings[key] = alive;
  },

  // ── Modifier mapping ──────────────────────────────────────────────────

  applyModifiers(el, modifiers) {
    const classMap = BZ_CLASS_MAP;
    const BOOL_ATTRS = BZ_BOOL_ATTRS;
    const store = (el && el._bzStore) || (this._root && this._root._bzStore) || State;

    (modifiers || []).forEach(rawMod => {
      const mod = String(rawMod || '').trim();
      if (!mod) return;

      // ── Two-way binding: [bind=stateKey] or [bind:value=stateKey] ──
      if (mod.startsWith('bind=') || mod.startsWith('bind:value=')) {
        const key = mod.split('=')[1].trim().replace(/^["']|["']$/g, '');
        if (isUnsafeKeySegment(key)) return;
        const isCheck = el.type === 'checkbox';
        const isRadio = el.type === 'radio';
        const baseKey = key.split('.')[0];

        const curVal = store.getPath(key);
        if (isCheck) el.checked = Boolean(curVal);
        else if (isRadio) el.checked = (el.value === String(curVal));
        else el.value = curVal !== undefined ? String(curVal) : '';

        const evt = (isCheck || isRadio || el.tagName === 'SELECT') ? 'change' : 'input';
        el.addEventListener(evt, () => {
          store.set(key, isCheck ? el.checked : el.value);
        });

        const unwatch = store.watch(baseKey, () => {
          if (el.isConnected === false) { unwatch(); return; }
          const val = store.getPath(key);
          if (isCheck) el.checked = Boolean(val);
          else if (isRadio) el.checked = (el.value === String(val));
          else if (el.value !== String(val !== undefined ? val : '')) {
            el.value = val !== undefined ? String(val) : '';
          }
        });
        registerRootCleanup(this._root, unwatch);
        return;
      }

      // ── Conditional class: [class:active=isActive] or [class:open=!closed]
      if (mod.startsWith('class:')) {
        const eq = mod.indexOf('=');
        if (eq !== -1) {
          const clsName = mod.slice(6, eq).trim();
          const rawExpr = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
          const negate = rawExpr.startsWith('!');
          const key = negate ? rawExpr.slice(1) : rawExpr;
          const baseKey = key.split('.')[0];
          const applyCls = () => {
            const val = Boolean(store.getPath(key));
            el.classList.toggle(clsName, negate ? !val : val);
          };
          applyCls();
          const unwatch = store.watch(baseKey, () => {
            if (el.isConnected === false) { unwatch(); return; }
            applyCls();
          });
          registerRootCleanup(this._root, unwatch);
          return;
        }
      }

      // ── Dynamic reactive attribute: [:disabled=isBusy], [:href=url]
      if (mod[0] === ':' && mod.includes('=')) {
        const eq = mod.indexOf('=');
        const attr = mod.slice(1, eq).trim();
        if (!isSafeAttrName(attr)) return;
        const rawExpr = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        const negate = rawExpr.startsWith('!');
        const key = negate ? rawExpr.slice(1) : rawExpr;
        const baseKey = key.split('.')[0];
        const isUrl = URL_ATTRS.has(attr.toLowerCase());

        const applyAttr = () => {
          let val = store.getPath(key);
          if (negate) val = !val;
          if (BOOL_ATTRS.has(attr) || attr === 'hidden') {
            if (val) el.setAttribute(attr, '');
            else el.removeAttribute(attr);
            if (attr in el && typeof el[attr] === 'boolean') el[attr] = Boolean(val);
          } else if (val == null || val === false) {
            el.removeAttribute(attr);
          } else {
            let sVal = String(val);
            if (isUrl) sVal = sanitizeUrl(sVal);
            el.setAttribute(attr, sVal);
          }
        };
        applyAttr();
        const unwatch = store.watch(baseKey, () => {
          if (el.isConnected === false) { unwatch(); return; }
          applyAttr();
        });
        registerRootCleanup(this._root, unwatch);
        return;
      }

      if (mod.startsWith('ref=')) {
        const name = mod.slice(4).trim().replace(/^["']|["']$/g, '');
        if (name) Refs.set(name, el);
        return;
      }

      if (mod.startsWith('@show=')) {
        const rawExpr = mod.slice(6).trim().replace(/^["']|["']$/g, '');
        const negate = rawExpr.startsWith('!');
        const key = negate ? rawExpr.slice(1) : rawExpr;
        const baseKey = key.split('.')[0];
        const apply = () => {
          const v = Boolean(store.getPath(key));
          el.style.display = (negate ? !v : v) ? '' : 'none';
        };
        apply();
        const unwatch = store.watch(baseKey, () => {
          if (el.isConnected === false) { unwatch(); return; }
          apply();
        });
        registerRootCleanup(this._root, unwatch);
        return;
      }

      if (mod.startsWith('@model=')) {
        const key = mod.slice(7).trim().replace(/^["']|["']$/g, '');
        if (isUnsafeKeySegment(key)) return;
        const curVal = store.getPath(key);
        const baseKey = key.split('.')[0];
        if (el.type === 'checkbox') el.checked = Boolean(curVal);
        else el.value = curVal !== undefined ? String(curVal) : '';
        const evt = (el.type === 'checkbox' || el.tagName === 'SELECT') ? 'change' : 'input';
        el.addEventListener(evt, () => store.set(key, el.type === 'checkbox' ? el.checked : el.value));
        const unwatch = store.watch(baseKey, () => {
          if (el.isConnected === false) { unwatch(); return; }
          const vv = store.getPath(key);
          if (el.type === 'checkbox') el.checked = Boolean(vv);
          else if (el.value !== String(vv !== undefined ? vv : '')) el.value = vv !== undefined ? String(vv) : '';
        });
        registerRootCleanup(this._root, unwatch);
        return;
      }

      if (mod === '@cloak' || mod === 'cloak') {
        el.setAttribute('bz-cloak', '');
        setTimeout(() => { try { el.removeAttribute('bz-cloak'); } catch (_) {} }, 0);
        return;
      }

      if (mod.startsWith('@transition=')) {
        const anim = mod.slice(12).trim().replace(/^["']|["']$/g, '');
        if (anim) el.classList.add(classMap[anim] || `bz-${anim}`);
        return;
      }

      if (mod.includes('=')) {
        const ei = mod.indexOf('=');
        const dname = mod.substring(0, ei).trim();
        if (dname && !dname.startsWith('@') && !dname.startsWith('bind') && Directives.get(dname)) {
          const val = mod.substring(ei + 1).trim().replace(/^["']|["']$/g, '');
          try { Directives.get(dname).mount(el, val); } catch (_) {}
          return;
        }
      }

      // ── Event handler: @event[.prevent|.stop|.once|.self|.enter|.escape] -> action(args)
      if (mod.startsWith('@')) {
        const em = mod.match(/@([\w:.-]+)\s*->\s*(.+)/);
        if (em) {
          const eventParts = em[1].split('.');
          const eventName = eventParts[0];
          const flags = new Set(eventParts.slice(1));
          const actionStr = em[2].trim();
          el._bzAction = actionStr;
          if (eventName === 'click') el._bzDirectClick = true;

          const handler = (e) => {
            if (flags.has('self') && e && e.target !== el) return;
            if (flags.has('enter') && e && e.key !== 'Enter') return;
            if ((flags.has('esc') || flags.has('escape')) && e && e.key !== 'Escape') return;
            if (flags.has('prevent') && e && typeof e.preventDefault === 'function') e.preventDefault();
            if (flags.has('stop') && e && typeof e.stopPropagation === 'function') e.stopPropagation();
            Renderer.executeAction(actionStr, e, el);
          };
          el.addEventListener(eventName, handler, flags.has('once') ? { once: true } : undefined);
        }
        return;
      }

      if (BOOL_ATTRS.has(mod)) {
        el.setAttribute(mod, '');
        return;
      }

      if (mod.includes('=')) {
        const ei = mod.indexOf('=');
        const attr = mod.substring(0, ei).trim();
        if (attr !== 'class' && !isSafeAttrName(attr)) return;
        const rawVal = mod.substring(ei + 1).trim().replace(/^["']|["']$/g, '');
        const isUrl = URL_ATTRS.has(attr.toLowerCase());

        if (rawVal.indexOf('{') !== -1) {
          const tpl = Parser.compileTemplate(rawVal);
          if (!tpl.static) {
            let prevDynClasses = [];
            const applyDynAttr = () => {
              let resolved = this.resolveBindings(rawVal, store);
              if (attr === 'class') {
                prevDynClasses.forEach(c => el.classList.remove(c));
                prevDynClasses = resolved.split(/\s+/).filter(Boolean);
                prevDynClasses.forEach(c => el.classList.add(c));
                return;
              }
              if (isUrl) resolved = sanitizeUrl(resolved);
              el.setAttribute(attr, resolved);
            };
            applyDynAttr();
            const seenKeys = new Set();
            for (let t = 0; t < tpl.keys.length; t++) {
              const baseKey = tpl.keys[t].split('.')[0];
              if (isUnsafeKeySegment(baseKey) || seenKeys.has(baseKey)) continue;
              seenKeys.add(baseKey);
              const unwatch = store.watch(baseKey, () => {
                if (el.isConnected === false) { unwatch(); return; }
                applyDynAttr();
              });
              registerRootCleanup(this._root, unwatch);
            }
            return;
          }
        }

        let val = rawVal;
        if (attr === 'class') {
          val.split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c));
          return;
        }
        if (isUrl) val = sanitizeUrl(val);
        el.setAttribute(attr, val);
        return;
      }

      el.classList.add(classMap[mod] || `bz-${mod}`);
    });
  },

  executeAction(action, event, el) {
    if (!action) return;
    const store = (el && el._bzStore) || (this._root && this._root._bzStore) || State;

    const parseVal = (raw) => {
      const t = String(raw).trim();
      if (t === '$event') return event;
      if (t === '$el' || t === '$element') return el;
      return safeParseActionArg(t);
    };

    const navM = action.match(/^navigate\(([^)]+)\)$/);
    if (navM) {
      Router.navigate(navM[1].trim().replace(/^["']|["']$/g, ''));
      return;
    }

    const setM = action.match(/^setState\(([\w.$-]+),\s*(.+)\)$/);
    if (setM) {
      const inner = action.slice(action.indexOf('(') + 1, action.lastIndexOf(')'));
      const parts = Parser.splitArgs(inner);
      if (parts.length >= 2) {
        store.set(parts[0].trim(), parseVal(parts.slice(1).join(',')));
        return;
      }
      store.set(setM[1], safeParseActionArg(setM[2]));
      return;
    }

    const incrM = action.match(/^increment\(([\w.$-]+)\)$/);
    if (incrM) { store.set(incrM[1], (Number(store.getPath(incrM[1])) || 0) + 1); return; }

    const decrM = action.match(/^decrement\(([\w.$-]+)\)$/);
    if (decrM) { store.set(decrM[1], (Number(store.getPath(decrM[1])) || 0) - 1); return; }

    const togM = action.match(/^toggle\(([\w.$-]+)\)$/);
    if (togM) { store.set(togM[1], !store.getPath(togM[1])); return; }

    const emitM = action.match(/^emit\(([^,)]+)(?:,\s*(.+))?\)$/);
    if (emitM) {
      const inner = action.slice(action.indexOf('(') + 1, action.lastIndexOf(')'));
      const parts = Parser.splitArgs(inner);
      EventBus.emit(parts[0].trim().replace(/^["']|["']$/g, ''), parts.length > 1 ? parseVal(parts.slice(1).join(',')) : undefined);
      return;
    }

    const pushM = action.match(/^push\(([\w.$-]+),\s*(.+)\)$/);
    if (pushM) {
      const inner = action.slice(action.indexOf('(') + 1, action.lastIndexOf(')'));
      const parts = Parser.splitArgs(inner);
      if (parts.length >= 2) {
        store.push(parts[0].trim(), parseVal(parts.slice(1).join(',')));
        return;
      }
      store.push(pushM[1], safeParseActionArg(pushM[2]));
      return;
    }

    const remM = action.match(/^remove\(([\w.$-]+),\s*(\d+)\)$/);
    if (remM) {
      store.remove(remM[1], parseInt(remM[2], 10));
      return;
    }

    const fnName = action.split('(')[0].trim();
    const methodFn = (_customMethodResolver && /^[A-Za-z_]\w*$/.test(fnName))
      ? _customMethodResolver(fnName)
      : null;
    if (typeof methodFn === 'function') {
      const openIdx = action.indexOf('(');
      const closeIdx = action.lastIndexOf(')');
      let args;
      if (openIdx === -1 || closeIdx === -1 || closeIdx < openIdx) {
        args = [event, el];
      } else {
        const rawInner = action.substring(openIdx + 1, closeIdx).trim();
        args = rawInner ? Parser.splitArgs(rawInner).map(parseVal) : [event, el];
      }
      methodFn(...args);
      return;
    }

    const pluginAction = Plugins.findAction(action);
    if (pluginAction) pluginAction(action, event, el);
  }
};

registerStateBindingHooks({
  updateBindings: (k, v, st) => Renderer.updateBindings(k, v, st),
  resetBindings: () => { Renderer._bindings = Object.create(null); }
});

registerRouteNodeRenderer((n) => Renderer.renderNode(n));
