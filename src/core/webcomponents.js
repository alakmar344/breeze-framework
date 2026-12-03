import { safeDestr } from 'destr';
import { nanoid } from 'nanoid';
import { isUnsafeKeySegment } from './config.js';
import { Parser } from './parser.js';
import { State, createStore } from './state.js';
import { Renderer } from './renderer.js';
import { Lifecycle } from './registries.js';

// ═══════════════════════════════════════════════════════════════════════
// WEB COMPONENTS — Native Custom Elements with Scoped State, Move Safety,
// ElementInternals, and Property <-> Attribute Reflection
// ═══════════════════════════════════════════════════════════════════════

function parseAttrVal(val) {
  if (val === null) return undefined;
  if (val === '') return true;
  if (val === 'true') return true;
  if (val === 'false') return false;
  try {
    const parsed = safeDestr(val);
    return parsed;
  } catch (_) {
    return val;
  }
}

export function defineElement(tagName, template, options = {}) {
  if (typeof customElements === 'undefined') return undefined;
  const existing = customElements.get(tagName);
  if (existing) return existing;

  const observedAttrs = Array.isArray(options.observedAttributes) ? options.observedAttributes.slice() : [];
  const useShadow = options.shadow === true;
  const reflectProps = options.reflectProps !== false;

  class BreezeCustomElement extends HTMLElement {
    static get observedAttributes() {
      return observedAttrs;
    }

    constructor() {
      super();
      this._bzId = nanoid(8);
      this._root = useShadow ? this.attachShadow({ mode: 'open' }) : this;
      this._internals = typeof this.attachInternals === 'function' ? (() => { try { return this.attachInternals(); } catch (_) { return null; } })() : null;
      this._mounted = false;
      this._scoped = options.scoped !== false;
      this._store = null;
      this._moving = false;
    }

    _ensureStore() {
      if (this._store) return this._store;
      const initial = Object.assign({}, options.initialState || {});
      for (let i = 0; i < observedAttrs.length; i++) {
        const attr = observedAttrs[i];
        if (!isUnsafeKeySegment(attr) && this.hasAttribute(attr)) {
          initial[attr] = parseAttrVal(this.getAttribute(attr));
        }
      }
      this._store = this._scoped ? createStore(initial) : State;
      this.store = this._store;
      this.state = this._store;
      this.watch = (k, fn) => this._store.watch(k, fn);
      if (!this._scoped) {
        Object.keys(initial).forEach(k => State.set(k, initial[k]));
      }
      return this._store;
    }

    connectedCallback() {
      this._ensureStore();
      if (!this._mounted) {
        this._mounted = true;
        const ast = typeof template === 'string' ? Parser.parse(template) : template;
        if (ast && ast.length) {
          Renderer.render(ast, this._root, { store: this._store, preserveGlobalBindings: true });
        }
        Lifecycle.triggerMount(this._root);
      }
      if (typeof options.connected === 'function') {
        options.connected.call(this);
      }
    }

    connectedMoveCallback() {
      // Node.moveBefore(): preserve state, store, and DOM without tear-down
    }

    disconnectedCallback() {
      // Allow DOM reparenting without destroying store state; clean up DOM watchers if needed
      if (typeof options.disconnected === 'function') {
        options.disconnected.call(this);
      }
    }

    dispose() {
      Renderer.cleanupRoot(this._root);
      if (this._store && this._scoped) {
        this._store.reset();
      }
      this._mounted = false;
    }

    emit(eventName, detail) {
      if (typeof CustomEvent === 'undefined') return;
      this.dispatchEvent(new CustomEvent(eventName, {
        detail,
        bubbles: true,
        composed: true
      }));
    }

    attributeChangedCallback(name, oldVal, newVal) {
      if (oldVal === newVal || isUnsafeKeySegment(name)) return;
      const val = parseAttrVal(newVal);
      if (this._store) this._store.set(name, val);
      else if (!this._scoped) State.set(name, val);
      if (typeof options.attributeChanged === 'function') {
        options.attributeChanged.call(this, name, oldVal, newVal);
      }
    }
  }

  // Reflect observed attributes as ergonomic JS properties (avoiding global attrs)
  const GLOBAL_ATTRS = new Set(['style', 'class', 'id', 'slot', 'part', 'title', 'lang', 'dir', 'hidden', 'tabindex']);
  if (reflectProps) {
    for (let i = 0; i < observedAttrs.length; i++) {
      const attr = observedAttrs[i];
      if (GLOBAL_ATTRS.has(attr) || isUnsafeKeySegment(attr) || (attr in BreezeCustomElement.prototype)) continue;
      Object.defineProperty(BreezeCustomElement.prototype, attr, {
        get() {
          if (this._store) return this._store.get(attr);
          return this.hasAttribute(attr) ? parseAttrVal(this.getAttribute(attr)) : undefined;
        },
        set(v) {
          if (v === undefined || v === null || v === false) {
            this.removeAttribute(attr);
          } else if (v === true) {
            this.setAttribute(attr, '');
          } else if (typeof v === 'object') {
            this.setAttribute(attr, JSON.stringify(v));
          } else {
            this.setAttribute(attr, String(v));
          }
          if (this._store) this._store.set(attr, v);
        },
        configurable: true,
        enumerable: true
      });
    }
  }

  customElements.define(tagName, BreezeCustomElement);
  return BreezeCustomElement;
}
