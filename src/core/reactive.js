import {
  signal as _alienSignal,
  computed as _alienComputed,
  effect as _alienEffect,
  startBatch as _alienStartBatch,
  endBatch as _alienEndBatch,
  getBatchDepth as _alienBatchDepth
} from 'alien-signals';
import { Profiler, registerProfilerHooks } from './profiler.js';
import { reportError } from './config.js';
import { EventBus } from './registries.js';

// ═══════════════════════════════════════════════════════════════════════
// SIGNALS — Fine-grained push-pull reactivity (powered by alien-signals)
// with Object.is semantics, MAX_UPDATE_DEPTH loop guard, autoBatch, and
// zero-leak opt-in DevTools graph inspection.
// ═══════════════════════════════════════════════════════════════════════

const MAX_UPDATE_DEPTH = 100;
let autoBatchEnabled = false;
let autoBatchFlushScheduled = false;
let autoBatchOpen = false;
let currentEvaluatingRunner = null;
const _syncRunQueue = new Set();

export function enableAutoBatch() {
  autoBatchEnabled = true;
}

export function disableAutoBatch() {
  autoBatchEnabled = false;
  if (autoBatchOpen) {
    autoBatchOpen = false;
    autoBatchFlushScheduled = false;
    _alienEndBatch();
  }
}

export function isAutoBatchEnabled() {
  return autoBatchEnabled;
}

function flushAutoBatch() {
  autoBatchFlushScheduled = false;
  if (autoBatchOpen) {
    autoBatchOpen = false;
    _alienEndBatch();
  }
}

function ensureAutoBatchStarted() {
  if (!autoBatchOpen) {
    autoBatchOpen = true;
    _alienStartBatch();
  }
  if (!autoBatchFlushScheduled) {
    autoBatchFlushScheduled = true;
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(flushAutoBatch);
    } else {
      Promise.resolve().then(flushAutoBatch);
    }
  }
}

export function batch(fn) {
  _alienStartBatch();
  try {
    return fn();
  } finally {
    _alienEndBatch();
  }
}

export function flushSync() {
  flushAutoBatch();
}

// ── Opt-in Reactive Graph Tracking & Diagnostics ───────────────────────
export let reactiveIdCounter = 0;
export const reactiveNodes = new Map();
export let _diagTracking = false;

export function enableDiagTracking() {
  _diagTracking = true;
}

export function disableDiagTracking() {
  _diagTracking = false;
  reactiveNodes.clear();
}

export function resetDiagnosticsState() {
  _diagTracking = true;
  reactiveNodes.clear();
  reactiveIdCounter = 0;
}

registerProfilerHooks({ enableDiagTracking });

export function safeSerializeValue(val) {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const type = typeof val;
  if (type === 'number' || type === 'boolean' || type === 'string') return val;
  if (type === 'bigint') return val.toString() + 'n';
  if (type === 'function') return `[Function: ${val.name || 'anonymous'}]`;
  if (typeof Element !== 'undefined' && val instanceof Element) return `<${val.tagName.toLowerCase()}>`;
  if (Array.isArray(val)) {
    return val.length <= 10 ? val.map(safeSerializeValue) : `Array(${val.length})`;
  }
  if (type === 'object') {
    try {
      JSON.stringify(val);
      return val;
    } catch (_) {
      return '[Circular / Complex Object]';
    }
  }
  return String(val);
}

export function detectGraphCycles(nodes, edges) {
  const adj = new Map();
  (nodes || []).forEach(n => adj.set(n.id, []));
  (edges || []).forEach(e => {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  });

  const state = new Map(); // 0: unvisited, 1: visiting, 2: visited
  const cycles = [];

  function dfs(u, path) {
    state.set(u, 1);
    path.push(u);
    const neighbors = adj.get(u) || [];
    for (const v of neighbors) {
      const vState = state.get(v) || 0;
      if (vState === 1) {
        const cycleStart = path.indexOf(v);
        if (cycleStart !== -1) {
          cycles.push(path.slice(cycleStart).concat([v]));
        }
      } else if (vState === 0) {
        dfs(v, path);
      }
    }
    path.pop();
    state.set(u, 2);
  }

  (nodes || []).forEach(n => {
    if ((state.get(n.id) || 0) === 0) dfs(n.id, []);
  });

  return { hasCycle: cycles.length > 0, cycles };
}

/**
 * Longest Increasing Subsequence (patience) for keyed list minimal-move reorder.
 */
export function lisKeepSet(positions) {
  const n = positions.length;
  const predecessors = new Array(n).fill(-1);
  const tails = [];
  const tailPos = [];
  for (let i = 0; i < n; i++) {
    const v = positions[i];
    if (v === -1) continue;
    let lo = 0, hi = tailPos.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tailPos[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) predecessors[i] = tails[lo - 1];
    if (lo === tailPos.length) {
      tailPos.push(v);
      tails.push(i);
    } else {
      tailPos[lo] = v;
      tails[lo] = i;
    }
  }
  const keep = new Set();
  let k = tails.length ? tails[tails.length - 1] : -1;
  while (k !== -1 && k !== undefined) {
    keep.add(k);
    k = predecessors[k];
  }
  return keep;
}

const NEG_ZERO_SENTINEL = Symbol('breeze:-0');

export function signal(initialValue, label) {
  let cachedValue = initialValue;
  const inner = _alienSignal(Object.is(initialValue, -0) ? NEG_ZERO_SENTINEL : initialValue);
  const subscribers = new Set();
  const id = 'sig_' + (++reactiveIdCounter);
  const nodeLabel = label || `signal_${id}`;
  let disposed = false;

  if (_diagTracking) {
    reactiveNodes.set(id, {
      id,
      type: 'signal',
      label: nodeLabel,
      getVal: () => cachedValue,
      subscribers
    });
  }

  function notifyDirectSubscribers() {
    if (subscribers.size === 0) return;
    if (subscribers.size === 1) {
      for (const fn of subscribers) {
        try { fn(cachedValue); } catch (err) { reportError(err, 'signal'); }
        break;
      }
      return;
    }
    const list = Array.from(subscribers);
    for (let i = 0; i < list.length; i++) {
      try { list[i](cachedValue); } catch (err) { reportError(err, 'signal'); }
    }
  }

  return {
    get value() {
      if (disposed && typeof console !== 'undefined' && console.warn) {
        console.warn(`[Breeze] Reading disposed signal "${nodeLabel}".`);
      }
      if (currentEvaluatingRunner) {
        currentEvaluatingRunner._readSignals.add(id);
        if (_diagTracking && currentEvaluatingRunner._depNodes) {
          currentEvaluatingRunner._depNodes.add(id);
        }
      }
      const raw = inner();
      return raw === NEG_ZERO_SENTINEL ? -0 : raw;
    },
    set value(newValue) {
      if (disposed) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn(`[Breeze] Writing disposed signal "${nodeLabel}" — no-op.`);
        }
        return;
      }
      // Enforce strict Object.is semantics (NaN === NaN -> no-op; +0 vs -0 -> update)
      if (Object.is(cachedValue, newValue)) return;
      cachedValue = newValue;
      Profiler.recordSignalUpdate();

      if (_diagTracking) {
        try { EventBus.emit('breeze:signal', { id, label: nodeLabel, value: newValue }); } catch (_) {}
      }

      // Guard synchronous self-mutating effect loops up to MAX_UPDATE_DEPTH
      if (
        currentEvaluatingRunner &&
        currentEvaluatingRunner._isEffect &&
        currentEvaluatingRunner._readSignals.has(id)
      ) {
        currentEvaluatingRunner._selfWrites++;
        if (currentEvaluatingRunner._selfWrites > MAX_UPDATE_DEPTH) {
          reportError(
            new Error(`[Breeze] Maximum recursive update depth (${MAX_UPDATE_DEPTH}) exceeded: effect repeatedly triggered itself synchronously.`),
            'effect'
          );
          return;
        }
      }

      if (autoBatchEnabled && _alienBatchDepth() === 0) {
        ensureAutoBatchStarted();
      }

      inner(Object.is(newValue, -0) ? NEG_ZERO_SENTINEL : newValue);
      notifyDirectSubscribers();

      // If an active effect self-wrote to its own dependency outside a batch,
      // re-run it iteratively so self-looping logic hits MAX_UPDATE_DEPTH cleanly.
      if (
        currentEvaluatingRunner &&
        currentEvaluatingRunner._isEffect &&
        currentEvaluatingRunner._readSignals.has(id) &&
        _alienBatchDepth() === 0
      ) {
        _syncRunQueue.add(currentEvaluatingRunner);
      }
    },
    peek() {
      return cachedValue;
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    dispose() {
      disposed = true;
      subscribers.clear();
      if (_diagTracking) reactiveNodes.delete(id);
    },
    _subscribers: subscribers,
    _nodeId: id,
    _nodeType: 'signal',
    label: nodeLabel
  };
}

export function computed(fn, label) {
  let cachedValue;
  let hasCached = false;
  let evaluating = false;
  let disposed = false;
  const subscribers = new Set();
  const id = 'comp_' + (++reactiveIdCounter);
  const nodeLabel = label || `computed_${id}`;

  const runner = {
    _isEffect: false,
    _readSignals: new Set(),
    _depNodes: new Set(),
    _nodeId: id
  };

  const inner = _alienComputed(() => {
    if (evaluating) {
      reportError(
        new Error('[Breeze] Cyclic computed dependency detected: a computed signal cannot depend on its own evaluation.'),
        'computed'
      );
      return cachedValue;
    }
    const prev = currentEvaluatingRunner;
    currentEvaluatingRunner = runner;
    runner._readSignals.clear();
    runner._depNodes.clear();
    evaluating = true;
    try {
      const next = fn();
      if (!hasCached || !Object.is(cachedValue, next)) {
        cachedValue = next;
        hasCached = true;
      }
      return cachedValue;
    } catch (err) {
      reportError(err, 'computed');
      return cachedValue;
    } finally {
      evaluating = false;
      currentEvaluatingRunner = prev;
    }
  });

  if (_diagTracking) {
    reactiveNodes.set(id, {
      id,
      type: 'computed',
      label: nodeLabel,
      getVal: () => cachedValue,
      runner,
      subscribers
    });
  }

  return {
    get value() {
      if (disposed && typeof console !== 'undefined' && console.warn) {
        console.warn(`[Breeze] Reading disposed computed "${nodeLabel}".`);
      }
      if (currentEvaluatingRunner) {
        currentEvaluatingRunner._readSignals.add(id);
        if (_diagTracking && currentEvaluatingRunner._depNodes) {
          currentEvaluatingRunner._depNodes.add(id);
        }
      }
      if (disposed) return cachedValue;
      return inner();
    },
    peek() {
      return cachedValue;
    },
    subscribe(subFn) {
      subscribers.add(subFn);
      const stop = _alienEffect(() => {
        const v = inner();
        subFn(v);
      });
      return () => {
        subscribers.delete(subFn);
        stop();
      };
    },
    dispose() {
      disposed = true;
      runner._readSignals.clear();
      runner._depNodes.clear();
      subscribers.clear();
      reactiveNodes.delete(id);
    },
    _nodeId: id,
    _nodeType: 'computed',
    label: nodeLabel
  };
}

export function effect(fn, label) {
  let disposed = false;
  const id = 'eff_' + (++reactiveIdCounter);
  const nodeLabel = label || `effect_${id}`;

  const runner = {
    _isEffect: true,
    _selfWrites: 0,
    _readSignals: new Set(),
    _depNodes: new Set(),
    _nodeId: id
  };

  if (_diagTracking) {
    reactiveNodes.set(id, {
      id,
      type: 'effect',
      label: nodeLabel,
      getVal: () => '[Effect]',
      runner
    });
  }

  const runUserFn = () => {
    if (disposed) return;
    const prev = currentEvaluatingRunner;
    currentEvaluatingRunner = runner;
    runner._readSignals.clear();
    runner._depNodes.clear();
    runner._selfWrites = 0;
    let keepLooping = true;
    let iter = 0;
    try {
      while (keepLooping && !disposed) {
        keepLooping = false;
        _syncRunQueue.delete(runner);
        fn();
        if (_syncRunQueue.has(runner)) {
          _syncRunQueue.delete(runner);
          if (++iter > MAX_UPDATE_DEPTH) {
            reportError(
              new Error(`[Breeze] Infinite loop detected: effect repeatedly triggered itself synchronously (${MAX_UPDATE_DEPTH} iterations).`),
              'effect'
            );
            break;
          }
          keepLooping = true;
        }
      }
    } catch (err) {
      reportError(err, 'effect');
    } finally {
      currentEvaluatingRunner = prev;
      if (_diagTracking) {
        try { EventBus.emit('breeze:effect', { id, label: nodeLabel, runCount: iter }); } catch (_) {}
      }
    }
  };

  const stopAlien = _alienEffect(runUserFn);

  return () => {
    disposed = true;
    stopAlien();
    runner._readSignals.clear();
    runner._depNodes.clear();
    _syncRunQueue.delete(runner);
    reactiveNodes.delete(id);
  };
}
