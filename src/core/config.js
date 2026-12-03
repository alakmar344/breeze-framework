import { sanitizeUrl as _braintreeSanitizeUrl } from '@braintree/sanitize-url';
import { decode as _decodeEntities } from 'he';
import _escapeHtml from 'escape-html';
import { filterXSS as _filterXSS } from 'xss';
import createDOMPurify from 'dompurify';
import { isScriptProtocol } from 'ufo';

// ── Configuration & Security Core ───────────────────────────────────────
export const BreezeConfig = {
  warn: true,
  security: {
    sanitizeUrls: true,
    blockInlineEventAttrs: true,
    blockDangerousTags: true
  }
};

let _activeErrorBoundary = null;
let _errorReporter = null;

export function registerErrorReporter(fn) {
  _errorReporter = typeof fn === 'function' ? fn : null;
}

export function setErrorBoundaryHandler(fn) {
  _activeErrorBoundary = typeof fn === 'function' ? fn : null;
}

export function reportError(err, context = 'runtime') {
  if (_activeErrorBoundary && typeof _activeErrorBoundary === 'function') {
    try {
      _activeErrorBoundary(err, context);
      return;
    } catch (_) {}
  }
  if (_errorReporter) {
    try {
      _errorReporter('breeze:error', { error: err, context });
    } catch (_) {}
  }
  if (BreezeConfig.warn && typeof console !== 'undefined' && console.error) {
    console.error(`[Breeze Error in ${context}]:`, err);
  }
}

const UNSAFE_KEY_SEGMENTS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__'
]);

export function isUnsafeKeySegment(segment) {
  return typeof segment === 'string' && UNSAFE_KEY_SEGMENTS.has(segment);
}

const SAFE_TAG_RE = /^[a-zA-Z][a-zA-Z0-9-]*$/;
const DANGEROUS_TAGS = new Set([
  'script',
  'object',
  'embed',
  'applet',
  'base',
  'foreignobject'
]);

export function isSafeTagName(tag) {
  if (!tag || typeof tag !== 'string') return false;
  if (!SAFE_TAG_RE.test(tag)) return false;
  if (BreezeConfig.security.blockDangerousTags && DANGEROUS_TAGS.has(tag.toLowerCase())) {
    return false;
  }
  return true;
}

const SAFE_ATTR_RE = /^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/;
export const BZ_CLASS_MAP = {
  sticky: 'bz-sticky', hero: 'bz-hero', center: 'bz-center',
  'pad-sm': 'bz-pad-sm', 'pad-md': 'bz-pad-md',
  'pad-lg': 'bz-pad-lg', 'pad-xl': 'bz-pad-xl',
  grid: 'bz-grid', 'grid-2': 'bz-grid-2', 'grid-3': 'bz-grid-3', 'grid-4': 'bz-grid-4',
  flex: 'bz-flex', column: 'bz-column', wrap: 'bz-wrap',
  'gap-sm': 'bz-gap-sm', 'gap-md': 'bz-gap-md', 'gap-lg': 'bz-gap-lg',
  'full-width': 'bz-full-width', 'full-height': 'bz-full-height',
  'align-center': 'bz-align-center', 'align-start': 'bz-align-start',
  'align-end': 'bz-align-end', 'justify-center': 'bz-justify-center',
  'justify-between': 'bz-justify-between', 'justify-end': 'bz-justify-end',
  dark: 'bz-dark', light: 'bz-light',
  primary: 'bz-primary', secondary: 'bz-secondary', accent: 'bz-accent',
  success: 'bz-success', warning: 'bz-warning', danger: 'bz-danger',
  outline: 'bz-outline', ghost: 'bz-ghost', info: 'bz-info',
  bold: 'bz-bold', italic: 'bz-italic', muted: 'bz-muted',
  small: 'bz-small', large: 'bz-large',
  'text-left': 'bz-text-left', 'text-right': 'bz-text-right', 'text-center': 'bz-text-center',
  shadow: 'bz-shadow', rounded: 'bz-rounded',
  'hover-lift': 'bz-hover-lift', 'hover-glow': 'bz-hover-glow',
  'hover-scale': 'bz-hover-scale',
  'fade-in': 'bz-fade-in', 'slide-up': 'bz-slide-up',
  'slide-left': 'bz-slide-left', 'slide-right': 'bz-slide-right',
  bounce: 'bz-bounce', pulse: 'bz-pulse', 'zoom-in': 'bz-zoom-in',
  active: 'active', hidden: 'bz-hidden',
  'mt-sm': 'bz-mt-sm', 'mt-md': 'bz-mt-md', 'mt-lg': 'bz-mt-lg',
  'mb-sm': 'bz-mb-sm', 'mb-md': 'bz-mb-md', 'mb-lg': 'bz-mb-lg',
  'no-wrap': 'bz-no-wrap',
  blueberry: 'bz-blueberry', 'btn-blueberry': 'bz-btn-blueberry',
  'card-glass': 'bz-card-glass', glass: 'bz-card-glass',
  switch: 'bz-switch', 'badge-blueberry': 'bz-badge-blueberry',
  'stat-card': 'bz-stat-card', 'btn-glow': 'bz-btn-glow',
  glow: 'bz-btn-glow', tabs: 'bz-tabs'
};

export const BZ_BOOL_ATTRS = new Set([
  'disabled', 'checked', 'readonly', 'required',
  'selected', 'multiple', 'autofocus'
]);

export const URL_ATTRS = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'xlink:href',
  'poster',
  'data',
  'cite',
  'background'
]);

export function isSafeAttrName(attr) {
  if (!attr || typeof attr !== 'string') return false;
  const trimmed = attr.trim();
  if (!SAFE_ATTR_RE.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (BreezeConfig.security.blockInlineEventAttrs && lower.startsWith('on')) return false;
  if (lower === 'srcdoc') return false;
  return true;
}

export function escHtml(str) {
  if (str == null) return '';
  const s = typeof str === 'string' ? str : String(str);
  // Fast single scan skips string work for 95%+ of plain text; text nodes only need & < > escaped
  if (s.indexOf('&') === -1 && s.indexOf('<') === -1 && s.indexOf('>') === -1) {
    return s;
  }
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escAttr(str) {
  if (str == null) return '';
  const s = typeof str === 'string' ? str : String(str);
  if (
    s.indexOf('&') === -1 &&
    s.indexOf('<') === -1 &&
    s.indexOf('>') === -1 &&
    s.indexOf('"') === -1 &&
    s.indexOf("'") === -1
  ) {
    return s;
  }
  return _escapeHtml(s);
}

export function sanitizeUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (!BreezeConfig.security.sanitizeUrls) return url;

  // Decode HTML entities first so &#106;avascript: or java&#x09;script: cannot bypass
  let decoded = url;
  try {
    decoded = _decodeEntities(url);
  } catch (_) {}

  const compact = decoded.replace(/[\x00-\x1f\x7f-\x9f\s]+/g, '');
  if (/^(?:javascript|vbscript):/i.test(compact) || isScriptProtocol(compact)) {
    if (BreezeConfig.warn && typeof console !== 'undefined' && console.warn) {
      console.warn(`[Breeze Security] Blocked dangerous pseudo-protocol URL: "${url}"`);
    }
    return 'about:blank';
  }
  if (/^data:text\/html/i.test(compact) || /^data:image\/svg\+xml/i.test(compact)) {
    if (BreezeConfig.warn && typeof console !== 'undefined' && console.warn) {
      console.warn(`[Breeze Security] Blocked dangerous data URL: "${url}"`);
    }
    return 'about:blank';
  }

  // Defer to @braintree/sanitize-url on the decoded URL for RFC scheme validation
  const sanitized = _braintreeSanitizeUrl(decoded);
  if (sanitized === 'about:blank' && compact !== 'about:blank') {
    if (BreezeConfig.warn && typeof console !== 'undefined' && console.warn) {
      console.warn(`[Breeze Security] Blocked unsafe URL: "${url}"`);
    }
    return 'about:blank';
  }

  return url;
}

let _cachedPurifier = null;
let _purifierChecked = false;

function getBrowserDOMPurify() {
  if (typeof window === 'undefined' || !window.document) return null;
  if (_purifierChecked) return _cachedPurifier;
  _purifierChecked = true;
  try {
    const dp = createDOMPurify(window);
    if (dp && dp.isSupported) {
      // Self-test against synthetic DOM environments (e.g. happy-dom NodeIterator quirks)
      const probe = dp.sanitize('<div onclick="alert(1)"><script>x</script>ok</div>');
      if (!probe.includes('<script') && !probe.includes('onclick')) {
        _cachedPurifier = dp;
        return dp;
      }
    }
  } catch (_) {}
  _cachedPurifier = null;
  return null;
}

export function sanitizeHtml(html, options = {}) {
  if (html == null) return '';
  const raw = String(html);
  if (!raw) return '';

  const dp = getBrowserDOMPurify();
  if (dp) {
    const cfg = Object.assign(
      {
        FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'base'],
        FORBID_ATTR: ['srcdoc']
      },
      options.domPurify || {}
    );
    return dp.sanitize(raw, cfg);
  }

  return _filterXSS(raw, {
    stripIgnoreTag: true,
    stripIgnoreTagBody: ['script', 'style', 'iframe', 'object', 'embed'],
    onTagAttr(tag, name, value) {
      if (!isSafeAttrName(name)) return '';
      if (URL_ATTRS.has(name.toLowerCase())) {
        const clean = sanitizeUrl(value);
        if (clean === 'about:blank') return '';
      }
    },
    ...(options.xss || {})
  });
}

export function setSafeHTML(el, html, options = {}) {
  if (!el) return;
  const raw = html == null ? '' : String(html);
  // Prefer the native Sanitizer API when present (Modern Web Guidance)
  if (typeof el.setHTML === 'function') {
    try {
      el.setHTML(raw, options.sanitizer ? { sanitizer: options.sanitizer } : undefined);
      return;
    } catch (_) {}
  }
  el.innerHTML = sanitizeHtml(raw, options);
}
