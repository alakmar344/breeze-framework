import mitt from 'mitt';
import { registerErrorReporter } from './config.js';

// ═══════════════════════════════════════════════════════════════════════
// COMPONENTS, LIFECYCLE, EVENT BUS & PLUGINS
// ═══════════════════════════════════════════════════════════════════════

let _apiProvider = null;

export function registerApiProvider(fn) {
  _apiProvider = typeof fn === 'function' ? fn : null;
}

export const Components = {
  _registry: Object.create(null),
  register(name, def) {
    this._registry[name] = def;
  },
  get(name) {
    return Object.prototype.hasOwnProperty.call(this._registry, name) ? this._registry[name] : undefined;
  }
};

export const Lifecycle = {
  _mountHooks: [],
  _destroyHooks: [],
  _updateHooks: [],

  onMount(fn) {
    if (typeof fn === 'function') this._mountHooks.push(fn);
    return () => {
      const idx = this._mountHooks.indexOf(fn);
      if (idx !== -1) this._mountHooks.splice(idx, 1);
    };
  },
  onDestroy(fn) {
    if (typeof fn === 'function') this._destroyHooks.push(fn);
    return () => {
      const idx = this._destroyHooks.indexOf(fn);
      if (idx !== -1) this._destroyHooks.splice(idx, 1);
    };
  },
  onUpdate(fn) {
    if (typeof fn === 'function') this._updateHooks.push(fn);
    return () => {
      const idx = this._updateHooks.indexOf(fn);
      if (idx !== -1) this._updateHooks.splice(idx, 1);
    };
  },

  triggerMount(root)   { this._mountHooks.slice().forEach(h => h(root)); },
  triggerDestroy()     { this._destroyHooks.slice().forEach(h => h()); },
  triggerUnmount(root) { this._destroyHooks.slice().forEach(h => h(root)); },
  triggerUpdate(state) { this._updateHooks.slice().forEach(h => h(state)); }
};

// ── Global Event Bus powered by mitt ───────────────────────────────────
const _emitter = mitt();

export const EventBus = {
  _emitter,
  on(event, fn) {
    _emitter.on(event, fn);
    return () => _emitter.off(event, fn);
  },
  off(event, fn) {
    _emitter.off(event, fn);
  },
  emit(event, data) {
    _emitter.emit(event, data);
  },
  clear() {
    _emitter.all.clear();
  }
};

registerErrorReporter((event, data) => EventBus.emit(event, data));

// ── Plugins Registry ───────────────────────────────────────────────────
export const Plugins = {
  _registry: Object.create(null),

  register(name, plugin) {
    this._registry[name] = plugin;
    if (plugin && typeof plugin.install === 'function') {
      const api = _apiProvider ? _apiProvider() : null;
      plugin.install(api);
    }
  },

  get(name) {
    return Object.prototype.hasOwnProperty.call(this._registry, name) ? this._registry[name] : undefined;
  },

  findAction(action) {
    const fnName = String(action).split('(')[0].trim();
    for (const name in this._registry) {
      if (!Object.prototype.hasOwnProperty.call(this._registry, name)) continue;
      const p = this._registry[name];
      if (p && p.actions && Object.prototype.hasOwnProperty.call(p.actions, fnName) && typeof p.actions[fnName] === 'function') {
        return p.actions[fnName];
      }
    }
    return null;
  }
};
