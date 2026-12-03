import { match as _ptrMatch } from 'path-to-regexp';
import { LRUCache } from 'lru-cache';
import { parseQuery } from 'ufo';
import { sanitizeUrl, setSafeHTML } from './config.js';
import { Parser } from './parser.js';

// ═══════════════════════════════════════════════════════════════════════
// ROUTER — Hash & HTML5 History Mode (path-to-regexp + ufo + LRUCache)
// ═══════════════════════════════════════════════════════════════════════

let _outletNodeRenderer = null;

export function registerRouteNodeRenderer(fn) {
  _outletNodeRenderer = typeof fn === 'function' ? fn : null;
}

function toPtrPattern(pattern) {
  let p = String(pattern || '').trim();
  if (p === '*' || p === '/*') return '/*wildcard';
  if (p.endsWith('/*')) {
    p = p.slice(0, -2) + '{/*wildcard}';
  } else if (p.includes('*')) {
    p = p.replace(/\*/g, '*wildcard');
  }
  // Convert Breeze optional syntax /:id? -> {/:id} and :id? -> {:id}
  p = p.replace(/\/:(\w+)\?/g, '{/:$1}').replace(/:(\w+)\?/g, '{:$1}');
  return p;
}

export const Router = {
  _routes: Object.create(null),
  _mode: 'hash',
  _guards: [],
  _current: null,
  _initialized: false,
  _outlet: null,
  params: {},
  query: {},
  _regexCache: new LRUCache({ max: 200 }),
  _regexCacheLimit: 200,

  setMode(mode) {
    this._mode = mode === 'history' ? 'history' : 'hash';
    return this;
  },

  setOutlet(selector) {
    this._outlet = selector;
    return this;
  },

  reset() {
    this._routes = Object.create(null);
    this._guards = [];
    this._current = null;
    this._initialized = false;
    this._outlet = null;
    this.params = {};
    this.query = {};
    this._regexCache.clear();
    return this;
  },

  beforeEach(guardFn) {
    if (typeof guardFn === 'function') this._guards.push(guardFn);
    return this;
  },

  init() {
    if (this._initialized) { this.handleRoute(); return; }
    this._initialized = true;

    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', () => {
        if (this._mode === 'hash') this.handleRoute();
      });
      window.addEventListener('popstate', () => {
        this.handleRoute();
      });
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.handleRoute());
      } else {
        this.handleRoute();
      }
    }
  },

  route(pattern, handler) {
    this._routes[pattern] = handler;
    return this;
  },

  navigate(path) {
    const safeTarget = sanitizeUrl(String(path || '#'));
    if (safeTarget === 'about:blank') return;

    const from = this._current;
    const to = safeTarget;

    const runGuards = (idx) => {
      if (idx >= this._guards.length) {
        this._doNavigate(to);
        return;
      }
      let called = false;
      const next = (allow) => {
        if (called) return;
        called = true;
        if (allow === false) return;
        if (allow && typeof allow.then === 'function') {
          allow.then(v => { if (v !== false) runGuards(idx + 1); });
          return;
        }
        runGuards(idx + 1);
      };
      try {
        const ret = this._guards[idx](to, from, next);
        if (ret && typeof ret.then === 'function' && !called) {
          ret.then(v => { if (v !== false) runGuards(idx + 1); }).catch(() => {});
        } else if (this._guards[idx].length < 3 && !called) {
          if (ret === false) return;
          runGuards(idx + 1);
        }
      } catch (_) {
        return;
      }
    };
    runGuards(0);
  },

  _doNavigate(to) {
    if (typeof window !== 'undefined') {
      if (this._mode === 'history' && window.history && window.history.pushState) {
        window.history.pushState(null, '', to);
        this._current = to;
        this.handleRoute(to);
      } else {
        const hash = to.startsWith('#') ? to : '#' + to;
        const hashPath = hash.split('?')[0];
        const targetId = hashPath.slice(1).split('/')[0];
        const target = (typeof document !== 'undefined' && targetId)
          ? document.getElementById(targetId)
          : null;
        if (target && typeof target.scrollIntoView === 'function') {
          try {
            const reduced = typeof window.matchMedia === 'function' &&
              window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
          } catch (_) {
            target.scrollIntoView();
          }
          if (window.history && window.history.pushState) history.pushState(null, '', hash);
          this._current = hash;
          this.updateActiveLinks(hash);
        } else if (window.location) {
          window.location.hash = hash;
        }
        this.handleRoute(hash);
      }
    } else {
      this._current = to;
      this.handleRoute(to);
    }
  },

  handleRoute(overridePath) {
    let currentPath = overridePath;
    if (!currentPath && typeof window !== 'undefined') {
      currentPath = this._mode === 'history'
        ? (window.location.pathname + window.location.search)
        : (window.location.hash || '#');
    }
    currentPath = currentPath || this._current || '#';
    this._current = currentPath;

    // Parse query params safely via ufo
    this.query = {};
    const qIdx = currentPath.indexOf('?');
    if (qIdx !== -1) {
      const qStr = currentPath.substring(qIdx + 1).split('#')[0];
      try {
        const parsedQ = parseQuery(qStr);
        for (const k in parsedQ) {
          if (Object.prototype.hasOwnProperty.call(parsedQ, k) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
            this.query[k] = Array.isArray(parsedQ[k]) ? parsedQ[k][parsedQ[k].length - 1] : String(parsedQ[k] ?? '');
          }
        }
      } catch (_) {}
    }

    this.params = {};
    let matchedHandler = null;
    for (const pattern in this._routes) {
      if (!Object.prototype.hasOwnProperty.call(this._routes, pattern)) continue;
      const match = this._matchPattern(pattern, currentPath);
      if (match) {
        this.params = match.params;
        matchedHandler = this._routes[pattern];
        break;
      }
    }

    if (matchedHandler) {
      try {
        const ret = matchedHandler(currentPath, this.params, this.query);
        if (ret != null && this._outlet && typeof document !== 'undefined') {
          const outlet = document.querySelector(this._outlet);
          if (outlet) {
            if (typeof ret === 'string' && ret.trim().startsWith('<')) {
              setSafeHTML(outlet, ret);
            } else if (Array.isArray(ret)) {
              outlet.innerHTML = '';
              if (_outletNodeRenderer) {
                ret.forEach(n => { const el = _outletNodeRenderer(n); if (el) outlet.appendChild(el); });
              }
            } else if (typeof ret === 'string') {
              const ast = Parser.parse(ret);
              outlet.innerHTML = '';
              if (_outletNodeRenderer) {
                ast.forEach(n => { const el = _outletNodeRenderer(n); if (el) outlet.appendChild(el); });
              }
            }
          }
        }
        if (ret && typeof ret.then === 'function') ret.catch(() => {});
      } catch (e) {
        if (typeof console !== 'undefined' && console.error) console.error('[Breeze] Route handler error:', e);
      }
    }
    this.updateActiveLinks(currentPath);
  },

  _compiledPattern(pattern) {
    let hit = this._regexCache.get(pattern);
    if (hit) return hit;

    const ptrPattern = toPtrPattern(pattern);
    let matcher;
    try {
      matcher = _ptrMatch(ptrPattern, {
        decode: (val) => {
          try { return decodeURIComponent(val); } catch (_) { return val; }
        },
        trailing: true
      });
    } catch (_) {
      matcher = null;
    }

    const compiled = { matcher, raw: pattern };
    this._regexCache.set(pattern, compiled);
    return compiled;
  },

  _matchPattern(pattern, actual) {
    const qPos = actual.indexOf('?');
    let cleanPath = qPos === -1 ? actual : actual.slice(0, qPos);
    if (!pattern.startsWith('#')) {
      const hPos = cleanPath.indexOf('#');
      if (hPos !== -1 && hPos > 0) cleanPath = cleanPath.slice(0, hPos);
    }

    const nPattern = pattern.length > 1 ? pattern.replace(/\/+$/, '') : pattern;
    const nPath = cleanPath.length > 1 ? cleanPath.replace(/\/+$/, '') : cleanPath;

    if (nPattern === nPath) return { params: {} };
    if (nPattern === '*' || nPattern === '/*') return { params: { wildcard: nPath } };
    if (nPattern.endsWith('/*')) {
      const base = nPattern.slice(0, -2);
      if (nPath === base || nPath.startsWith(base + '/')) {
        return { params: { wildcard: nPath.slice(base.length + 1) } };
      }
      return null;
    }

    const { matcher } = this._compiledPattern(nPattern);
    if (!matcher) return null;
    const res = matcher(nPath);
    if (!res) return null;

    const params = {};
    for (const k in res.params) {
      const v = res.params[k];
      params[k] = Array.isArray(v) ? v.join('/') : v;
    }
    return { params };
  },

  updateActiveLinks(path) {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.bz-nav-link').forEach(a => {
      const isMatch = a.getAttribute('href') === path;
      a.classList.toggle('active', isMatch);
      if (isMatch) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }
};
