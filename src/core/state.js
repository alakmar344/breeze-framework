import { klona } from 'klona';
import { safeDestr } from 'destr';
import { isUnsafeKeySegment } from './config.js';

// ═══════════════════════════════════════════════════════════════════════
// STATE — Reactive store with prototype-safe cloning, signals & watchers
// ═══════════════════════════════════════════════════════════════════════

let _bindingUpdater = null;
let _bindingResetter = null;

export function registerStateBindingHooks({ updateBindings, resetBindings } = {}) {
  if (typeof updateBindings === 'function') _bindingUpdater = updateBindings;
  if (typeof resetBindings === 'function') _bindingResetter = resetBindings;
}

export function createStore(initial = {}) {
  const initialClone = () => {
    try {
      return klona(initial);
    } catch (_) {
      try {
        return safeDestr(JSON.stringify(initial));
      } catch (_) {
        return { ...initial };
      }
    }
  };

  const store = {
    _store: initialClone(),
    _watchers: Object.create(null),
    _computed: Object.create(null),
    _signals: Object.create(null),
    _computing: new Set(),

    getPath(key) {
      if (!key) return undefined;
      const parts = String(key).split('.');
      if (parts.some(isUnsafeKeySegment)) return undefined;
      let v = Object.prototype.hasOwnProperty.call(this._store, parts[0]) ? this._store[parts[0]] : undefined;
      for (let p = 1; p < parts.length && v != null; p++) {
        const seg = parts[p];
        if (!Object.prototype.hasOwnProperty.call(v, seg) && !Array.isArray(v)) {
          v = undefined;
          break;
        }
        v = v[seg];
      }
      return v;
    },

    _recomputeDependents(changedKeys) {
      if (!this._computing) this._computing = new Set();
      const cKeys = Object.keys(this._computed);
      for (let i = 0; i < cKeys.length; i++) {
        const cKey = cKeys[i];
        const c = this._computed[cKey];
        if (!c.deps.some(d => changedKeys.includes(d))) continue;
        if (this._computing.has(cKey)) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn(`[Breeze] Cyclic computed dependency detected for "${cKey}" — skipping re-evaluation.`);
          }
          continue;
        }
        this._computing.add(cKey);
        try {
          const next = c.fn(...c.deps.map(d => this.getPath(d)));
          if (!Object.is(next, this._store[cKey])) this.set(cKey, next);
        } finally {
          this._computing.delete(cKey);
        }
      }
    },

    _syncBoundSignal(key, value) {
      if (!this._signals[key]) return;
      try {
        const sig = this._signals[key];
        const syncing = sig._bzSyncing && sig._bzSyncing();
        if (!syncing && !Object.is(sig.peek(), value)) sig.value = value;
      } catch (_) {
        try { this._signals[key].value = value; } catch (_) {}
      }
    },

    set(key, value) {
      if (!key || isUnsafeKeySegment(key)) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn(`[Breeze] Refusing to set unsafe state key "${key}".`);
        }
        return;
      }

      if (typeof key === 'string' && key.includes('.')) {
        const parts = key.split('.');
        if (parts.some(isUnsafeKeySegment)) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn(`[Breeze] Refusing to set unsafe state path "${key}".`);
          }
          return;
        }
        let cur = this._store;
        for (let p = 0; p < parts.length - 1; p++) {
          const seg = parts[p];
          if (!Object.prototype.hasOwnProperty.call(cur, seg) || cur[seg] == null || typeof cur[seg] !== 'object') {
            cur[seg] = {};
          }
          cur = cur[seg];
        }
        const lastProp = parts[parts.length - 1];
        const prev = Object.prototype.hasOwnProperty.call(cur, lastProp) ? cur[lastProp] : undefined;
        if (Object.is(prev, value)) return;
        cur[lastProp] = value;

        const topKey = parts[0];
        this._syncBoundSignal(topKey, this._store[topKey]);
        this._syncBoundSignal(key, value);

        const watchers = this._watchers[topKey];
        if (watchers && watchers.length) {
          watchers.slice().forEach(fn => fn(this._store[topKey], this._store[topKey]));
        }
        if (this._watchers[key]) {
          this._watchers[key].slice().forEach(fn => fn(value, prev));
        }
        if (this !== State && State._watchers && State._watchers[topKey]) {
          State._watchers[topKey].slice().forEach(fn => fn(this._store[topKey], this._store[topKey]));
        }
        if (_bindingUpdater) _bindingUpdater(topKey, this._store[topKey], this);
        this._recomputeDependents([topKey, key]);
        return;
      }

      const prev = Object.prototype.hasOwnProperty.call(this._store, key) ? this._store[key] : undefined;
      if (Object.is(prev, value)) return;
      this._store[key] = value;

      this._syncBoundSignal(key, value);

      const watchers = this._watchers[key];
      if (watchers && watchers.length) {
        watchers.slice().forEach(fn => fn(value, prev));
      }
      if (this !== State && State._watchers && State._watchers[key]) {
        State._watchers[key].slice().forEach(fn => fn(value, prev));
      }

      if (_bindingUpdater) _bindingUpdater(key, value, this);
      this._recomputeDependents([key]);
    },

    get(key) {
      if (!key || isUnsafeKeySegment(key)) return undefined;
      return Object.prototype.hasOwnProperty.call(this._store, key) ? this._store[key] : undefined;
    },

    getAll() {
      return klona(this._store);
    },

    watch(key, fn) {
      if (!key || isUnsafeKeySegment(key) || typeof fn !== 'function') return () => {};
      if (!this._watchers[key]) this._watchers[key] = [];
      this._watchers[key].push(fn);
      return () => {
        const arr = this._watchers[key];
        if (arr) {
          const idx = arr.indexOf(fn);
          if (idx !== -1) arr.splice(idx, 1);
        }
      };
    },

    unwatch(key, fn) {
      const arr = this._watchers[key];
      if (arr) {
        const idx = arr.indexOf(fn);
        if (idx !== -1) arr.splice(idx, 1);
      }
    },

    computed(key, deps, fn) {
      if (isUnsafeKeySegment(key) || deps.includes(key)) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn(`[Breeze] Computed "${key}" depends on itself or is unsafe — skipped.`);
        }
        return;
      }
      this._computed[key] = { deps, fn };
      this._store[key] = fn(...deps.map(d => this.getPath(d)));
    },

    push(key, item) {
      const cur = this.getPath(key);
      const arr = Array.isArray(cur) ? [...cur] : [];
      arr.push(item);
      this.set(key, arr);
    },

    remove(key, index) {
      const cur = this.getPath(key);
      if (!Array.isArray(cur)) return;
      const arr = [...cur];
      arr.splice(index, 1);
      this.set(key, arr);
    },

    reset() {
      this._store = initialClone();
      this._watchers = Object.create(null);
      this._computed = Object.create(null);
      this._signals = Object.create(null);
      this._computing = new Set();
      if (this === State && _bindingResetter) {
        _bindingResetter();
      }
    }
  };
  return store;
}

export const State = createStore();
