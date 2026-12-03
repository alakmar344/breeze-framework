// ═══════════════════════════════════════════════════════════════════════
// PROFILER & DIAGNOSTICS — Zero-cycle observer hooks
// ═══════════════════════════════════════════════════════════════════════

let _enableDiagTracking = null;
let _readStateSnapshot = null;

export function registerProfilerHooks({ enableDiagTracking, getStateSnapshot } = {}) {
  if (typeof enableDiagTracking === 'function') _enableDiagTracking = enableDiagTracking;
  if (typeof getStateSnapshot === 'function') _readStateSnapshot = getStateSnapshot;
}

export const Profiler = {
  _enabled: false,
  _metrics: {
    renders: 0,
    renderTimeMs: 0,
    domOps: { create: 0, remove: 0, move: 0, text: 0, attr: 0 },
    signalUpdates: 0,
    keyedDiffs: 0,
    history: []
  },

  recordRender(ms) {
    this._metrics.renders++;
    this._metrics.renderTimeMs += ms;
    this._metrics.history.push({ type: 'render', ms, timestamp: Date.now() });
    if (this._metrics.history.length > 50) this._metrics.history.shift();
    if (ms > 16.6 && typeof console !== 'undefined' && console.warn) {
      console.warn(`[Breeze Profiler] Long frame detected: render took ${ms.toFixed(2)}ms (>16.6ms budget)`);
    }
    if (this._enabled) DevToolsHUD.update();
  },

  recordDomOp(type) {
    if (this._metrics.domOps[type] !== undefined) {
      this._metrics.domOps[type]++;
    }
    if (this._enabled && Math.random() < 0.1) DevToolsHUD.update();
  },

  recordSignalUpdate() {
    this._metrics.signalUpdates++;
    if (this._enabled && Math.random() < 0.1) DevToolsHUD.update();
  },

  recordKeyedDiff() {
    this._metrics.keyedDiffs++;
  },

  getReport() {
    let heap = 'N/A';
    if (typeof performance !== 'undefined' && performance.memory) {
      heap = (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) + ' MB';
    }
    return {
      renders: this._metrics.renders,
      renderTimeMs: parseFloat(this._metrics.renderTimeMs.toFixed(2)),
      domOps: { ...this._metrics.domOps },
      signalUpdates: this._metrics.signalUpdates,
      keyedDiffs: this._metrics.keyedDiffs,
      heapUsed: heap
    };
  },

  reset() {
    this._metrics = {
      renders: 0,
      renderTimeMs: 0,
      domOps: { create: 0, remove: 0, move: 0, text: 0, attr: 0 },
      signalUpdates: 0,
      keyedDiffs: 0,
      history: []
    };
    if (this._enabled) DevToolsHUD.update();
  }
};

// ── In-Browser DevTools HUD Overlay ──────────────────────────────────
export const DevToolsHUD = {
  _el: null,
  _visible: false,

  mount() {
    if (typeof document === 'undefined' || this._el) return;
    const el = document.createElement('div');
    el.id = 'breeze-devtools-hud';
    el.style.cssText = `
      position: fixed; bottom: 16px; right: 16px; z-index: 999999;
      background: rgba(15, 23, 42, 0.94); color: #f8fafc;
      backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px; line-height: 1.4; padding: 8px 12px;
      border-radius: 8px; border: 1px solid rgba(56, 189, 248, 0.25);
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);
      cursor: pointer; user-select: none; transition: all 0.2s ease;
    `;
    el.addEventListener('click', () => this.toggleExpand());
    document.body.appendChild(el);
    this._el = el;
    this._visible = true;
    this.update();
  },

  update() {
    if (!this._el) return;
    const rep = Profiler.getReport();
    const avgMs = rep.renders > 0 ? (rep.renderTimeMs / rep.renders).toFixed(1) : '0.0';
    const totalOps = rep.domOps.create + rep.domOps.remove + rep.domOps.move + rep.domOps.text;
    this._el.textContent = '';
    const brand = document.createElement('span');
    brand.style.cssText = 'color:#38bdf8;font-weight:700';
    brand.textContent = '🌊 Breeze';
    const stats = document.createElement('span');
    stats.textContent = ` | Renders: ${rep.renders} (${avgMs}ms) | DOM Ops: ${totalOps} | Signals: ${rep.signalUpdates}${rep.heapUsed !== 'N/A' ? ` | Heap: ${rep.heapUsed}` : ''}`;
    this._el.appendChild(brand);
    this._el.appendChild(stats);
  },

  toggleExpand() {
    if (!this._el) return;
    const rep = Profiler.getReport();
    if (typeof console !== 'undefined' && console.table) {
      console.table({
        'Total Renders': rep.renders,
        'Render Time (ms)': rep.renderTimeMs,
        'DOM Creates': rep.domOps.create,
        'DOM Removes': rep.domOps.remove,
        'DOM Moves': rep.domOps.move,
        'DOM Text Updates': rep.domOps.text,
        'Signal Updates': rep.signalUpdates,
        'Keyed List Diffs': rep.keyedDiffs,
        'Heap Memory': rep.heapUsed
      });
    }
    if (_readStateSnapshot && typeof console !== 'undefined' && console.log) {
      console.log('[Breeze DevTools] Live State Snapshot:', _readStateSnapshot());
    }
  }
};

// Keyboard shortcut Ctrl+Shift+B for DevTools HUD
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'B' || e.key === 'b')) {
      Profiler._enabled = !Profiler._enabled;
      if (Profiler._enabled) {
        if (_enableDiagTracking) _enableDiagTracking();
        DevToolsHUD.mount();
      } else if (DevToolsHUD._el) {
        DevToolsHUD._el.remove();
        DevToolsHUD._el = null;
        DevToolsHUD._visible = false;
      }
    }
  });
}
