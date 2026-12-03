import { LRUCache } from 'lru-cache';
import {
  sanitizeUrl,
  escHtml,
  escAttr,
  isSafeAttrName,
  isUnsafeKeySegment,
  URL_ATTRS,
  BZ_CLASS_MAP,
  BZ_BOOL_ATTRS
} from './config.js';
import { Parser } from './parser.js';
import { Directives } from './dx.js';

// ═══════════════════════════════════════════════════════════════════════
// SHARED CLASS MAP & STATIC ROW COMPILER HELPERS
// ═══════════════════════════════════════════════════════════════════════

export { BZ_CLASS_MAP, BZ_BOOL_ATTRS };

export function escHtmlFast(s) {
  return escHtml(s);
}

export function escAttrFast(s) {
  return escAttr(s);
}

const _TPL_MEMO = new LRUCache({ max: 512 });

function bzCompile(str) {
  let tpl = _TPL_MEMO.get(str);
  if (!tpl) {
    tpl = Parser.compileTemplate(str);
    _TPL_MEMO.set(str, tpl);
  }
  return tpl;
}

export function readSafeProp(obj, prop) {
  if (!obj || typeof obj !== 'object' || isUnsafeKeySegment(prop)) return undefined;
  if (!Object.prototype.hasOwnProperty.call(obj, prop) && !Array.isArray(obj)) return undefined;
  return obj[prop];
}

function bzRowVal(itemVar, item, isObj, index, key) {
  if (key === itemVar) {
    if (!isObj) return String(item);
    try { return JSON.stringify(item); } catch (_) { return String(item); }
  }
  if (key === `${itemVar}.index`) return String(index);
  if (key.startsWith(itemVar + '.')) {
    const prop = key.slice(itemVar.length + 1);
    if (isUnsafeKeySegment(prop)) return '';
    if (isObj) {
      const val = readSafeProp(item, prop);
      if (val !== undefined && val !== null) return String(val);
    }
    return '';
  }
  return `{${key}}`;
}

function bzIsToken(v) {
  return typeof v === 'string' && v.length > 2 && v.charCodeAt(0) === 123 && v.charCodeAt(v.length - 1) === 125;
}

export function bzTplText(str, itemVar, item, isObj, index) {
  if (str == null) return '';
  if (typeof str !== 'string') return escHtmlFast(str);
  if (str.indexOf('{') === -1) return escHtmlFast(str);
  const tpl = bzCompile(str);
  if (tpl.static) return escHtmlFast(str);
  let out = tpl.parts[0];
  for (let i = 0; i < tpl.keys.length; i++) {
    const v = bzRowVal(itemVar, item, isObj, index, tpl.keys[i]);
    out += (bzIsToken(v) ? v : escHtmlFast(v)) + tpl.parts[i + 1];
  }
  return out;
}

function bzTplAttr(str, itemVar, item, isObj, index) {
  if (typeof str !== 'string' || str.indexOf('{') === -1) return str;
  const tpl = bzCompile(str);
  if (tpl.static) return str;
  let out = tpl.parts[0];
  for (let i = 0; i < tpl.keys.length; i++) {
    const v = bzRowVal(itemVar, item, isObj, index, tpl.keys[i]);
    out += (bzIsToken(v) ? v : String(v)) + tpl.parts[i + 1];
  }
  return out;
}

export function bzModsHtml(mods, itemVar, item, isObj, index) {
  let classes = '';
  let attrs = '';
  for (let i = 0; i < (mods || []).length; i++) {
    const raw = mods[i];
    if (raw == null) continue;
    const mod = String(bzTplAttr(typeof raw === 'string' ? raw : String(raw), itemVar, item, isObj, index)).trim();
    if (
      !mod ||
      mod[0] === '@' ||
      mod[0] === ':' ||
      mod.startsWith('bind=') ||
      mod.startsWith('bind:value=') ||
      mod.startsWith('ref=') ||
      mod.startsWith('class:')
    ) {
      continue;
    }
    const eq = mod.indexOf('=');
    if (eq !== -1) {
      const attr = mod.slice(0, eq).trim();
      if (!attr || Directives.get(attr)) continue;
      if (attr === 'class') {
        const cv = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        classes += (classes ? ' ' : '') + cv;
        continue;
      }
      if (!isSafeAttrName(attr)) continue;
      let val = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (URL_ATTRS.has(attr.toLowerCase())) val = sanitizeUrl(val);
      attrs += ` ${attr}="${escAttrFast(val)}"`;
      continue;
    }
    if (BZ_BOOL_ATTRS.has(mod)) {
      attrs += ` ${mod}=""`;
      continue;
    }
    const cls = BZ_CLASS_MAP[mod] || `bz-${mod}`;
    classes += (classes ? ' ' : '') + cls;
  }
  return [classes, attrs];
}
