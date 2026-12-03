/*!
 * Breeze HTTP v2.5.0 — Production-grade, security-hardened data layer
 * Powered by ufo, lru-cache, destr, statuses, content-type, p-retry, p-timeout.
 */
import { joinURL as ufoJoinURL, parseURL, isScriptProtocol } from 'ufo';
import { LRUCache } from 'lru-cache';
import { safeDestr } from 'destr';
import { isEmpty as isEmptyStatus, isRetry as isRetryStatus } from 'statuses';
import { parse as parseContentType } from 'content-type';
import pRetry, { AbortError } from 'p-retry';
import pTimeout, { TimeoutError } from 'p-timeout';

const hasFetch = typeof fetch === 'function';
const HAS_ABORT_ANY = typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function';
const CRLF_RE = /[\r\n\0]/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export class HttpError extends Error {
  constructor(message, { code, status, statusText, response, data, request, cause } = {}) {
    super(message);
    this.name = 'HttpError';
    this.code = code || 'HTTP';
    this.status = status != null ? status : 0;
    this.statusText = statusText || '';
    this.response = response || null;
    this.data = data;
    this.request = request || null;
    if (cause) this.cause = cause;
  }
  get isHttpError() { return true; }
  get timeout() { return this.code === 'TIMEOUT'; }
  get aborted() { return this.code === 'ABORTED'; }
  get network() { return this.code === 'NETWORK'; }
}

const ABSOLUTE_RE = /^([a-z][a-z0-9+.-]*:)?\/\//i;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

export function joinURL(base, path) {
  if (!base) return path;
  if (!path) return base;
  const pStr = String(path);
  if (ABSOLUTE_RE.test(pStr) || SCHEME_RE.test(pStr)) return pStr;
  return ufoJoinURL(base, pStr);
}

export function encodeQuery(params, arrayFormat) {
  if (!params) return '';
  if (typeof params === 'string') return params.replace(/^\?/, '');
  if (typeof URLSearchParams !== 'undefined' && params instanceof URLSearchParams) return params.toString();
  const sp = new URLSearchParams();
  const add = (key, value) => {
    if (value === null || value === undefined) return;
    if (value instanceof Date) { sp.append(key, value.toISOString()); return; }
    if (typeof value === 'object') { sp.append(key, JSON.stringify(value)); return; }
    sp.append(key, String(value));
  };
  const keys = Object.keys(params);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (UNSAFE_KEYS.has(key)) continue;
    const val = params[key];
    if (Array.isArray(val)) {
      if (arrayFormat === 'bracket') {
        for (let j = 0; j < val.length; j++) add(key + '[]', val[j]);
      } else if (arrayFormat === 'comma') {
        const filtered = [];
        for (let j = 0; j < val.length; j++) {
          if (val[j] != null) filtered.push(val[j]);
        }
        if (filtered.length) sp.append(key, filtered.join(','));
      } else {
        for (let j = 0; j < val.length; j++) add(key, val[j]);
      }
    } else {
      add(key, val);
    }
  }
  return sp.toString();
}

export function withQuery(url, params, arrayFormat) {
  const q = encodeQuery(params, arrayFormat);
  if (!q) return url;
  const hashIdx = url.indexOf('#');
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const bare = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  return bare + (bare.indexOf('?') >= 0 ? '&' : '?') + q + hash;
}

function isPlainBody(body) {
  if (body == null) return false;
  if (typeof body === 'string') return false;
  if (typeof FormData !== 'undefined' && body instanceof FormData) return false;
  if (typeof Blob !== 'undefined' && body instanceof Blob) return false;
  if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) return false;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return false;
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) return false;
  return typeof body === 'object' || typeof body === 'number' || typeof body === 'boolean';
}

export function encodeBody(body) {
  if (body == null) return { body: undefined, contentType: null };
  if (isPlainBody(body)) return { body: JSON.stringify(body), contentType: 'application/json' };
  return { body, contentType: null };
}

const _ctCache = new LRUCache({ max: 256 });
function getMediaType(rawCt) {
  if (!rawCt) return '';
  const hit = _ctCache.get(rawCt);
  if (hit !== undefined) return hit;
  let parsed;
  try {
    parsed = parseContentType(rawCt).type.toLowerCase();
  } catch (_) {
    parsed = String(rawCt).split(';')[0].trim().toLowerCase();
  }
  _ctCache.set(rawCt, parsed);
  return parsed;
}

function parseJsonBody(raw, response) {
  if (!raw) return null;
  const clean = raw.charCodeAt(0) === 41 && (raw.startsWith(")]}',\n") || raw.startsWith(")]}',"))
    ? raw.replace(/^\)\]\}',\s*/, '')
    : raw;
  try {
    return safeDestr(clean);
  } catch (err) {
    throw new HttpError('Malformed or unsafe JSON response', {
      code: 'PARSE',
      status: response.status,
      statusText: response.statusText,
      response,
      cause: err
    });
  }
}

export async function parseResponse(response, responseType) {
  if (responseType === 'stream') return response.body;
  if (responseType === 'response') return response;

  if (isEmptyStatus(response.status)) return null;

  if (responseType === 'blob') return response.blob();
  if (responseType === 'arrayBuffer') return response.arrayBuffer();
  if (responseType === 'text') return response.text();

  if (responseType === 'json') {
    const raw = await response.text();
    return parseJsonBody(raw, response);
  }

  const ct = getMediaType(response.headers.get('content-type') || '');
  if (ct === 'application/json' || ct.endsWith('+json') || ct.includes('application/json')) {
    const raw = await response.text();
    return parseJsonBody(raw, response);
  }
  if (ct.startsWith('text/') || ct.includes('xml') || ct.includes('csv') || ct.includes('javascript') || ct === '') {
    return response.text();
  }
  if (typeof Blob !== 'undefined') return response.blob();
  return response.arrayBuffer();
}

const IDEMPOTENT = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
const EXTRA_RETRY_STATUS = new Set([408, 425, 429, 500]);

function shouldRetryHttpStatus(status, customSet) {
  if (customSet) return customSet.has(status);
  return isRetryStatus(status) || EXTRA_RETRY_STATUS.has(status);
}

function normalizeRetry(retry) {
  if (retry == null || retry === false) return { attempts: 0 };
  if (retry === true) retry = {};
  if (typeof retry === 'number') retry = { attempts: retry };
  return {
    attempts: retry.attempts != null ? retry.attempts : 2,
    minDelay: retry.minDelay != null ? retry.minDelay : 200,
    maxDelay: retry.maxDelay != null ? retry.maxDelay : 10000,
    factor: retry.factor != null ? retry.factor : 2,
    jitter: retry.jitter !== false,
    methods: retry.methods ? new Set(retry.methods.map((m) => m.toUpperCase())) : IDEMPOTENT,
    statuses: retry.statuses ? new Set(retry.statuses) : null,
    respectRetryAfter: retry.respectRetryAfter !== false,
    shouldRetry: typeof retry.shouldRetry === 'function' ? retry.shouldRetry : null,
  };
}

function backoffDelay(policy, attempt) {
  const base = policy.minDelay * Math.pow(policy.factor, attempt);
  const capped = Math.min(base, policy.maxDelay);
  if (!policy.jitter) return capped;
  return Math.random() * capped;
}

function parseRetryAfter(response) {
  if (!response) return null;
  const h = response.headers.get('retry-after');
  if (!h) return null;
  const secs = Number(h);
  if (!Number.isNaN(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(h);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}

function sleep(ms, signal) {
  if (ms <= 0 && !(signal && signal.aborted)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError(signal));
    const t = setTimeout(() => { cleanup(); resolve(); }, ms);
    const onAbort = () => { cleanup(); reject(abortError(signal)); };
    function cleanup() { clearTimeout(t); if (signal) signal.removeEventListener('abort', onAbort); }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function abortError(signal) {
  const reason = signal && signal.reason;
  if (reason instanceof HttpError) return reason;
  return new HttpError('Request aborted', { code: 'ABORTED', cause: reason });
}

export class HttpCache {
  constructor(max = 500) {
    this._max = max;
    this._lru = new LRUCache({ max });
  }
  get size() { return this._lru.size; }
  get(key) {
    return this._lru.get(key);
  }
  set(key, data, ttl, staleTtl) {
    const now = Date.now();
    this._lru.set(key, {
      data,
      freshUntil: ttl > 0 ? now + ttl : (ttl === Infinity ? Infinity : 0),
      staleUntil: staleTtl > 0 ? now + staleTtl : 0,
    });
  }
  delete(key) { return this._lru.delete(key); }
  clear() { this._lru.clear(); }
  invalidate(matcher) {
    if (matcher == null) { this.clear(); return; }
    for (const key of Array.from(this._lru.keys())) {
      let hit;
      if (typeof matcher === 'function') hit = matcher(key);
      else if (matcher instanceof RegExp) hit = matcher.test(key);
      else hit = key === matcher || key.indexOf(matcher) >= 0;
      if (hit) this._lru.delete(key);
    }
  }
}

function normalizeCacheOpt(cache) {
  if (cache == null || cache === false || cache === 'no-store') return null;
  if (cache === true || cache === 'default') return { ttl: 0, swr: 0 };
  if (typeof cache === 'number') return { ttl: cache, swr: 0 };
  return { ttl: cache.ttl || 0, swr: cache.swr || cache.staleWhileRevalidate || 0, key: cache.key };
}

function makeInterceptor() {
  const handlers = [];
  return {
    use(fn) { handlers.push(fn); return handlers.length - 1; },
    eject(id) { if (handlers[id]) handlers[id] = null; },
    clear() { handlers.length = 0; },
    _handlers: handlers,
  };
}

export function createClient(config = {}) {
  config = Object.assign({}, config);
  const cache = config.cache instanceof HttpCache ? config.cache : new HttpCache(config.cacheMax || 500);
  const inflight = new Map();
  const interceptors = {
    request: makeInterceptor(),
    response: makeInterceptor(),
    error: makeInterceptor(),
  };
  let refreshInFlight = null;

  function appendSafeHeaders(target, src) {
    if (!src) return;
    if (typeof Headers !== 'undefined' && src instanceof Headers) {
      src.forEach((v, k) => {
        if (!CRLF_RE.test(k) && !CRLF_RE.test(v)) target.set(k, v);
      });
      return;
    }
    const keys = Object.keys(src);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (UNSAFE_KEYS.has(k) || CRLF_RE.test(k)) continue;
      const val = src[k];
      if (val != null) {
        const sVal = String(val);
        if (!CRLF_RE.test(sVal)) target.set(k, sVal);
      }
    }
  }

  function mergeHeaders(baseH, reqH) {
    const h = new Headers();
    if (baseH) appendSafeHeaders(h, baseH);
    if (reqH) appendSafeHeaders(h, reqH);
    return h;
  }

  async function applyAuth(headers, opts) {
    const auth = opts.auth !== undefined ? opts.auth : config.auth;
    if (!auth) return;
    const token = typeof auth === 'function' ? await auth() : auth;
    if (!token) return;
    if (typeof token === 'string') {
      if (CRLF_RE.test(token)) throw new HttpError('Invalid header characters in auth token', { code: 'SECURITY' });
      if (!headers.has('authorization')) {
        headers.set('authorization', token.startsWith('Bearer ') || token.includes(' ') ? token : 'Bearer ' + token);
      }
    } else if (typeof token === 'object' && token.header && !headers.has(String(token.header).toLowerCase())) {
      const hdr = String(token.header);
      const val = String(token.value);
      if (CRLF_RE.test(hdr) || CRLF_RE.test(val)) {
        throw new HttpError('Invalid header characters in auth header', { code: 'SECURITY' });
      }
      headers.set(hdr, val);
    }
  }

  function cacheKeyFor(ctx) {
    if (ctx.cacheOpt && ctx.cacheOpt.key) return ctx.cacheOpt.key;
    const bodyKey = ctx.rawBody != null && typeof ctx.rawBody !== 'object' ? String(ctx.rawBody)
      : (isPlainBody(ctx.rawBody) ? JSON.stringify(ctx.rawBody) : '');
    return ctx.method + ' ' + ctx.url + (bodyKey ? ' ' + bodyKey : '');
  }

  async function attempt(ctx) {
    let controller = null;
    let combined = ctx.externalSignal || undefined;
    if (ctx.timeout > 0) {
      controller = new AbortController();
      if (ctx.externalSignal) {
        if (HAS_ABORT_ANY) {
          combined = AbortSignal.any([controller.signal, ctx.externalSignal]);
        } else {
          combined = controller.signal;
          const onExt = () => controller.abort(ctx.externalSignal.reason);
          if (ctx.externalSignal.aborted) controller.abort(ctx.externalSignal.reason);
          else ctx.externalSignal.addEventListener('abort', onExt, { once: true });
        }
      } else {
        combined = controller.signal;
      }
    } else if (combined && combined.aborted) {
      throw abortError(combined);
    }

    const fetchPromise = ctx.fetchImpl(ctx.url, {
      method: ctx.method,
      headers: ctx.headers,
      body: ctx.body,
      signal: combined,
      credentials: ctx.credentials,
      mode: ctx.mode,
      cache: ctx.fetchCache,
      redirect: ctx.redirect,
      referrerPolicy: ctx.referrerPolicy,
      keepalive: ctx.keepalive,
    });

    try {
      if (ctx.timeout > 0) {
        return await pTimeout(fetchPromise, {
          milliseconds: ctx.timeout,
          message: () => {
            if (controller) controller.abort();
            return `Request timed out after ${ctx.timeout}ms`;
          }
        });
      }
      return await fetchPromise;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (err instanceof TimeoutError) {
        if (controller) controller.abort();
        throw new HttpError(`Request timed out after ${ctx.timeout}ms`, {
          code: 'TIMEOUT',
          request: { method: ctx.method, url: ctx.url },
          cause: err
        });
      }
      const isAbort = err && (err.name === 'AbortError' || (ctx.externalSignal && ctx.externalSignal.aborted));
      if (isAbort) throw abortError(ctx.externalSignal || combined);
      throw new HttpError(err && err.message ? err.message : 'Network request failed', {
        code: 'NETWORK',
        request: { method: ctx.method, url: ctx.url },
        cause: err
      });
    }
  }

  async function runWithRetry(ctx) {
    const policy = ctx.retry;
    if (policy.attempts <= 0) {
      return attempt(ctx);
    }

    let finalResponse;
    let attemptNum = 0;

    try {
      finalResponse = await pRetry(async () => {
        if (ctx.externalSignal && ctx.externalSignal.aborted) {
          throw new AbortError(abortError(ctx.externalSignal));
        }

        let response = null;
        let error = null;
        try {
          response = await attempt(ctx);
        } catch (err) {
          error = err;
        }

        const canRetryMethod = policy.methods.has(ctx.method) && attemptNum < policy.attempts;
        const isAborted = error && error.code === 'ABORTED';
        let doRetry = false;

        if (!isAborted && canRetryMethod) {
          if (policy.shouldRetry) {
            doRetry = await policy.shouldRetry({ error, response, attempt: attemptNum, ctx });
          } else if (error) {
            doRetry = error.code === 'NETWORK' || error.code === 'TIMEOUT';
          } else if (response && shouldRetryHttpStatus(response.status, policy.statuses)) {
            doRetry = true;
          }
        }

        if (doRetry) {
          let waitMs = backoffDelay(policy, attemptNum);
          if (policy.respectRetryAfter) {
            const ra = parseRetryAfter(response);
            if (ra != null) waitMs = ra;
          }
          attemptNum++;
          if (response && response.body && typeof response.body.cancel === 'function') {
            try { response.body.cancel(); } catch (_) {}
          }
          if (waitMs > 0) await sleep(waitMs, ctx.externalSignal);
          const retryErr = error || new Error(`HTTP retry status ${response.status}`);
          throw retryErr;
        }

        if (error) {
          throw new AbortError(error);
        }
        return response;
      }, {
        retries: policy.attempts,
        factor: 1,
        minTimeout: 0,
        maxTimeout: 0,
        randomize: false,
        signal: ctx.externalSignal
      });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (err && err.originalError instanceof HttpError) throw err.originalError;
      if (err && err.cause instanceof HttpError) throw err.cause;
      if (ctx.externalSignal && ctx.externalSignal.aborted) throw abortError(ctx.externalSignal);
      throw err;
    }

    return finalResponse;
  }

  async function request(method, url, opts = {}) {
    if (!hasFetch && !config.fetch && !opts.fetch) {
      throw new HttpError('No global fetch available in this runtime; pass { fetch } to createClient', { code: 'NETWORK' });
    }
    method = method.toUpperCase();

    let ctx = {
      method,
      url,
      baseURL: opts.baseURL !== undefined ? opts.baseURL : config.baseURL,
      params: opts.params,
      query: opts.query || opts.params,
      rawBody: opts.body,
      headers: opts.headers,
      responseType: opts.responseType || config.responseType || 'auto',
      timeout: opts.timeout !== undefined ? opts.timeout : (config.timeout || 0),
      credentials: opts.credentials !== undefined ? opts.credentials : config.credentials,
      mode: opts.mode,
      redirect: opts.redirect,
      referrerPolicy: opts.referrerPolicy,
      keepalive: opts.keepalive,
      fetchCache: opts.fetchCache,
      externalSignal: opts.signal,
      meta: opts.meta || {},
      fetchImpl: opts.fetch || config.fetch || fetch,
      _opts: opts,
    };

    if (interceptors.request._handlers.length) {
      for (const h of interceptors.request._handlers) {
        if (!h) continue;
        const res = await h(ctx);
        if (res) ctx = res;
      }
    }

    ctx.url = withQuery(joinURL(ctx.baseURL, ctx.url), ctx.query, config.arrayFormat || opts.arrayFormat);
    const parsedProtocol = parseURL(ctx.url).protocol || '';
    const compactUrl = String(ctx.url).replace(/[\u0000-\u001f\s]+/g, '');
    if (
      !opts.allowUnsafeUrl &&
      (isScriptProtocol(parsedProtocol) || /^(?:javascript|vbscript|data:text\/html|data:image\/svg\+xml):/i.test(compactUrl))
    ) {
      throw new HttpError('Blocked unsafe script protocol URL', {
        code: 'SECURITY',
        request: { method: ctx.method, url: ctx.url }
      });
    }

    const headers = mergeHeaders(config.headers, ctx.headers);
    const enc = (method === 'GET' || method === 'HEAD') ? { body: undefined, contentType: null } : encodeBody(ctx.rawBody);
    if (enc.contentType && !headers.has('content-type')) headers.set('content-type', enc.contentType);
    if (ctx.responseType === 'json' && !headers.has('accept')) headers.set('accept', 'application/json');
    await applyAuth(headers, opts);
    ctx.headers = headers;
    ctx.body = enc.body;
    ctx.retry = normalizeRetry(opts.retry !== undefined ? opts.retry : config.retry);

    ctx.cacheOpt = normalizeCacheOpt(opts.cache !== undefined ? opts.cache : (method === 'GET' ? config.cache : null));
    const cacheable = !!ctx.cacheOpt && (method === 'GET' || opts.cache != null);
    const dedupe = opts.dedupe !== undefined ? opts.dedupe : (config.dedupe !== false && method === 'GET');
    const key = (cacheable || dedupe) ? cacheKeyFor(ctx) : null;

    if (cacheable && !opts.cacheBust) {
      const entry = cache.get(key);
      if (entry) {
        const now = Date.now();
        const fresh = entry.freshUntil === Infinity || entry.freshUntil > now;
        if (fresh) return finalize(entry.data, opts, null, ctx, true);
        const staleOk = entry.staleUntil && entry.staleUntil > now;
        if (staleOk) {
          revalidate(method, url, opts).catch(() => {});
          return finalize(entry.data, opts, null, ctx, true);
        }
      }
    }

    if (dedupe && inflight.has(key)) {
      return inflight.get(key);
    }

    const promise = execute(ctx, key, cacheable, opts);
    if (dedupe && key) {
      inflight.set(key, promise);
      const cleanup = () => { if (inflight.get(key) === promise) inflight.delete(key); };
      promise.then(cleanup, cleanup);
    }
    return promise;
  }

  async function execute(ctx, key, cacheable, opts) {
    let response;
    try {
      response = await runWithRetry(ctx);
    } catch (err) {
      return handleError(err, ctx, opts);
    }

    if (interceptors.response._handlers.length) {
      for (const h of interceptors.response._handlers) {
        if (!h) continue;
        const r = await h(response, ctx);
        if (r) response = r;
      }
    }

    const onUnauthorized = opts.onUnauthorized || config.onUnauthorized;
    if (response.status === 401 && onUnauthorized && !ctx._refreshed) {
      try {
        if (!refreshInFlight) refreshInFlight = Promise.resolve(onUnauthorized(ctx)).finally(() => { refreshInFlight = null; });
        const ok = await refreshInFlight;
        if (ok !== false) {
          const retried = Object.assign({}, ctx, { _refreshed: true });
          retried.headers = mergeHeaders(config.headers, opts.headers);
          const enc = (ctx.method === 'GET' || ctx.method === 'HEAD') ? { body: undefined } : encodeBody(ctx.rawBody);
          retried.body = enc.body;
          await applyAuth(retried.headers, opts);
          response = await runWithRetry(retried);
        }
      } catch (_) {}
    }

    if (!response.ok && (opts.throwHttpErrors !== false && config.throwHttpErrors !== false)) {
      let data;
      try { data = await parseResponse(response.clone ? response.clone() : response, ctx.responseType); } catch (_) { data = undefined; }
      const err = new HttpError(`Request failed with status ${response.status}`, {
        code: 'HTTP', status: response.status, statusText: response.statusText,
        response, data, request: { method: ctx.method, url: ctx.url },
      });
      return handleError(err, ctx, opts);
    }

    const data = await parseResponse(response, ctx.responseType);
    if (cacheable && key && ctx.method === 'GET') {
      cache.set(key, data, ctx.cacheOpt.ttl || 0, ctx.cacheOpt.swr || 0);
    }
    return finalize(data, opts, response, ctx, false);
  }

  async function handleError(err, ctx, opts) {
    let finalErr = err;
    for (const h of interceptors.error._handlers) {
      if (!h) continue;
      try {
        const r = await h(finalErr, ctx);
        if (r !== undefined) {
          return finalize(r, opts, null, ctx, false);
        }
      } catch (e) { finalErr = e; }
    }
    throw finalErr;
  }

  function finalize(data, opts, response, ctx, fromCache) {
    if (opts.raw || (opts.meta && opts.meta.raw)) {
      return {
        data,
        response,
        status: response ? response.status : (fromCache ? 200 : 0),
        headers: response ? response.headers : null,
        fromCache
      };
    }
    return data;
  }

  async function revalidate(method, url, opts) {
    const freshOpts = Object.assign({}, opts, { cacheBust: true, dedupe: false });
    await request(method, url, freshOpts);
  }

  return {
    request,
    get: (url, opts) => request('GET', url, opts),
    delete: (url, opts) => request('DELETE', url, opts),
    head: (url, opts) => request('HEAD', url, opts),
    options: (url, opts) => request('OPTIONS', url, opts),
    post: (url, body, opts) => request('POST', url, Object.assign({}, opts, { body })),
    put: (url, body, opts) => request('PUT', url, Object.assign({}, opts, { body })),
    patch: (url, body, opts) => request('PATCH', url, Object.assign({}, opts, { body })),
    interceptors,
    cache,
    config,
    extend(extra = {}) {
      const merged = Object.assign({}, config, extra);
      if (config.headers || extra.headers) {
        merged.headers = Object.assign({}, config.headers, extra.headers);
      }
      merged.cache = cache;
      return createClient(merged);
    },
  };
}

export const http = createClient();

export function makeResource(signalFactory) {
  if (typeof signalFactory !== 'function') {
    throw new Error('makeResource requires a signal factory');
  }
  return function resource(fetcher, options = {}) {
    const data = signalFactory(options.initialData !== undefined ? options.initialData : undefined);
    const error = signalFactory(null);
    const loading = signalFactory(false);
    const fetching = signalFactory(false);
    let controller = null;
    let runId = 0;

    async function load(runOpts = {}) {
      const id = ++runId;
      if (controller) { try { controller.abort(); } catch (_) {} }
      controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const isInitial = data.peek() === undefined || runOpts.reset;
      if (isInitial) loading.value = true;
      fetching.value = true;
      error.value = null;
      try {
        const result = await fetcher({ signal: controller ? controller.signal : undefined, refetch: () => load({}) });
        if (id !== runId) return;
        data.value = result;
        error.value = null;
      } catch (err) {
        if (id !== runId) return;
        if (err && err.code === 'ABORTED') return;
        error.value = err;
        if (typeof options.onError === 'function') options.onError(err);
      } finally {
        if (id === runId) { loading.value = false; fetching.value = false; }
      }
    }

    const api = {
      data, error, loading, fetching,
      refetch: (o) => load(o || {}),
      abort() { if (controller) { try { controller.abort(); } catch (_) {} } },
      mutate(next) {
        data.value = typeof next === 'function' ? next(data.peek()) : next;
        return data.value;
      },
    };

    if (options.immediate !== false) load({});
    return api;
  };
}

export function installInto(Breeze) {
  if (!Breeze || Breeze.__httpInstalled) return Breeze;
  Breeze.createClient = createClient;
  Breeze.http = http;
  Breeze.HttpError = HttpError;
  Breeze.HttpCache = HttpCache;
  if (typeof Breeze.signal === 'function' && !Breeze.resource) {
    Breeze.resource = makeResource(Breeze.signal);
  }
  Breeze.__httpInstalled = true;
  return Breeze;
}

const BreezeHttpAPI = {
  version: '2.5.0',
  createClient,
  http,
  HttpError,
  HttpCache,
  encodeQuery,
  withQuery,
  joinURL,
  encodeBody,
  parseResponse,
  makeResource,
  installInto,
};

export const version = '2.5.0';
export default BreezeHttpAPI;
