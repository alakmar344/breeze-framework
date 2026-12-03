import { pipe as _vPipe, string as _vString, email as _vEmail, safeParse as _vSafeParse } from 'valibot';
import { createFocusTrap } from 'focus-trap';
import { klona } from 'klona';
import { batch, signal, computed } from './reactive.js';
import { EventBus } from './registries.js';
import { isUnsafeKeySegment } from './config.js';

// ═══════════════════════════════════════════════════════════════════════
// DX — context, refs, scheduler, i18n, forms (Valibot + Zod), a11y,
// custom directives, suspense, portal, errorBoundary
// ═══════════════════════════════════════════════════════════════════════

export const Context = {
  _map: Object.create(null),
  provide(key, value) {
    if (isUnsafeKeySegment(key)) return;
    this._map[key] = value;
    EventBus.emit(`breeze:context:${key}`, value);
  },
  inject(key, fallback) {
    return Object.prototype.hasOwnProperty.call(this._map, key) ? this._map[key] : fallback;
  },
  clear() {
    this._map = Object.create(null);
  }
};

export const Refs = {
  _map: Object.create(null),
  set(name, el) {
    if (!isUnsafeKeySegment(name)) this._map[name] = el;
  },
  get(name) {
    return Object.prototype.hasOwnProperty.call(this._map, name) ? this._map[name] : null;
  },
  clear() {
    this._map = Object.create(null);
  }
};

export const Scheduler = {
  _queue: new Set(),
  _scheduled: false,
  schedule(fn) {
    this._queue.add(fn);
    if (!this._scheduled) {
      this._scheduled = true;
      const flush = () => {
        this._scheduled = false;
        const jobs = Array.from(this._queue);
        this._queue.clear();
        batch(() => {
          jobs.forEach(j => { try { j(); } catch (_) {} });
        });
      };
      if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => flush());
      else if (typeof setImmediate !== 'undefined') setImmediate(flush);
      else setTimeout(flush, 0);
    }
  },
  tick() {
    return new Promise(res => {
      if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => res());
      else setTimeout(() => res(), 0);
    });
  }
};

export const I18n = {
  _locale: 'en',
  _dicts: Object.create(null),
  locale(l) {
    if (l && !isUnsafeKeySegment(l)) {
      this._locale = l;
      EventBus.emit('breeze:locale', l);
    }
    return this._locale;
  },
  add(locale, dict) {
    if (!locale || isUnsafeKeySegment(locale)) return;
    this._dicts[locale] = Object.assign(Object.create(null), this._dicts[locale] || {}, dict);
  },
  t(key, vars) {
    const dict = this._dicts[this._locale];
    let s = (dict && Object.prototype.hasOwnProperty.call(dict, key)) ? dict[key] : key;
    if (vars) {
      for (const k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          s = String(s).split(`{${k}}`).join(String(vars[k]));
        }
      }
    }
    return s;
  }
};

const EMAIL_SCHEMA = _vPipe(_vString(), _vEmail());

export const Forms = {
  v: { pipe: _vPipe, string: _vString, email: _vEmail, safeParse: _vSafeParse },
  required(val) {
    return (val === null || val === undefined || val === '') ? 'Required' : null;
  },
  email(val) {
    if (!val) return null;
    const res = _vSafeParse(EMAIL_SCHEMA, String(val));
    return res.success ? null : 'Invalid email';
  },
  min(len) {
    return (val) => (String(val || '').length < len ? `Min ${len} chars` : null);
  },
  max(len) {
    return (val) => (String(val || '').length > len ? `Max ${len} chars` : null);
  },
  pattern(regex, message = 'Invalid format') {
    return (val) => (!val || regex.test(String(val)) ? null : message);
  },
  validate(value, rules) {
    const errors = [];
    (rules || []).forEach(r => {
      try {
        const e = typeof r === 'function' ? r(value) : null;
        if (e) errors.push(e);
      } catch (_) {}
    });
    return errors;
  },
  validateObject(obj, schema) {
    const out = {};
    for (const k in schema) {
      if (!Object.prototype.hasOwnProperty.call(schema, k)) continue;
      const errs = this.validate(obj ? obj[k] : undefined, schema[k]);
      if (errs.length) out[k] = errs;
    }
    return out;
  },
  // Validates against either a Valibot schema or a Zod schema (duck-typed safeParse)
  fromSchema(schema, data) {
    if (!schema) return { success: true, data, errors: {} };
    // Valibot schema object (has '~standard' or kind/type)
    if (typeof schema.safeParse === 'function') {
      const res = schema.safeParse(data);
      if (res.success) return { success: true, data: res.data, errors: {} };
      const errors = {};
      const issues = (res.error && (res.error.issues || res.error.errors)) || [];
      issues.forEach(iss => {
        const key = (iss.path && iss.path.length) ? iss.path.join('.') : '_form';
        if (!errors[key]) errors[key] = [];
        errors[key].push(iss.message || 'Invalid value');
      });
      return { success: false, data: null, errors };
    }
    const res = _vSafeParse(schema, data);
    if (res.success) return { success: true, data: res.output, errors: {} };
    const errors = {};
    (res.issues || []).forEach(iss => {
      const key = (iss.path && iss.path.length) ? iss.path.map(p => p.key).join('.') : '_form';
      if (!errors[key]) errors[key] = [];
      errors[key].push(iss.message || 'Invalid value');
    });
    return { success: false, data: null, errors };
  },
  createForm(initialValues = {}, rulesOrSchema = {}) {
    const base = klona(initialValues);
    const values = signal(klona(base));
    const errors = signal({});
    const touched = signal({});
    const submitting = signal(false);
    const isSchema = rulesOrSchema && (typeof rulesOrSchema.safeParse === 'function' || rulesOrSchema.kind === 'schema' || rulesOrSchema.type === 'object');

    const dirty = computed(() => JSON.stringify(values.value) !== JSON.stringify(base));
    const isValid = computed(() => Object.keys(errors.value).length === 0);

    const validateAll = () => {
      const cur = values.value;
      const nextErrs = isSchema
        ? Forms.fromSchema(rulesOrSchema, cur).errors
        : Forms.validateObject(cur, rulesOrSchema);
      errors.value = nextErrs;
      return Object.keys(nextErrs).length === 0;
    };

    return {
      values,
      errors,
      touched,
      submitting,
      dirty,
      isValid,
      setField(name, val) {
        if (isUnsafeKeySegment(name)) return;
        values.value = Object.assign({}, values.peek(), { [name]: val });
        touched.value = Object.assign({}, touched.peek(), { [name]: true });
        validateAll();
      },
      validate: validateAll,
      async handleSubmit(onValid) {
        if (!validateAll()) return false;
        submitting.value = true;
        try {
          if (typeof onValid === 'function') await onValid(klona(values.peek()));
          return true;
        } finally {
          submitting.value = false;
        }
      },
      reset() {
        values.value = klona(base);
        errors.value = {};
        touched.value = {};
        submitting.value = false;
      }
    };
  }
};

export const A11y = {
  announce(msg) {
    if (typeof document === 'undefined' || !document.body) return;
    let live = document.getElementById('bz-a11y-live');
    if (!live) {
      live = document.createElement('div');
      live.id = 'bz-a11y-live';
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;';
      document.body.appendChild(live);
    }
    live.textContent = String(msg);
  },
  focus(selOrEl) {
    if (typeof document === 'undefined') return;
    const el = typeof selOrEl === 'string' ? document.querySelector(selOrEl) : selOrEl;
    if (el && el.focus) {
      try {
        if (!el.hasAttribute('tabindex') && el.tabIndex < 0) el.setAttribute('tabindex', '-1');
      } catch (_) {}
      el.focus();
    }
  },
  trapFocus(container, options = {}) {
    if (typeof document === 'undefined' || !container) return () => {};
    try {
      const trap = createFocusTrap(container, {
        fallbackFocus: container,
        allowOutsideClick: true,
        escapeDeactivates: options.escapeDeactivates !== false,
        ...options
      });
      trap.activate();
      return () => {
        try { trap.deactivate(); } catch (_) {}
      };
    } catch (_) {
      const sel = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
      const keyHandler = (e) => {
        if (e.key !== 'Tab') return;
        const items = Array.from(container.querySelectorAll(sel));
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      };
      container.addEventListener('keydown', keyHandler);
      return () => container.removeEventListener('keydown', keyHandler);
    }
  }
};

export const Directives = {
  _registry: Object.create(null),
  register(name, def) {
    if (!isUnsafeKeySegment(name)) this._registry[name] = def;
  },
  get(name) {
    return Object.prototype.hasOwnProperty.call(this._registry, name) ? this._registry[name] : undefined;
  }
};

export function codeframe(source, line) {
  if (!source || !line) return '';
  const lines = String(source).split('\n');
  const start = Math.max(0, line - 3), end = Math.min(lines.length, line + 2);
  let out = '';
  for (let i = start; i < end; i++) {
    const marker = (i + 1 === line) ? '>' : ' ';
    out += `${marker} ${i + 1} | ${lines[i]}\n`;
  }
  return out;
}

export function suspense(promise, { fallback, onError } = {}) {
  const state = signal('pending');
  const data = signal(null);
  const error = signal(null);
  Promise.resolve(promise).then(
    v => { data.value = v; state.value = 'ready'; },
    e => { error.value = e; state.value = 'error'; if (onError) { try { onError(e); } catch (_) {} } }
  );
  return { state, data, error, fallback: fallback || null };
}

export function portal(children, target) {
  return { type: 'portal', children, target };
}

export function errorBoundary(fn, fallback) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      return r.catch(e => (typeof fallback === 'function' ? fallback(e) : fallback));
    }
    return r;
  } catch (e) {
    return (typeof fallback === 'function') ? fallback(e) : fallback;
  }
}
