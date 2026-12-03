import { safeDestr } from 'destr';
import {
  sanitizeUrl,
  escHtml,
  escAttr,
  isSafeTagName,
  isSafeAttrName,
  isUnsafeKeySegment,
  URL_ATTRS
} from './config.js';
import { Parser } from './parser.js';
import { BZ_CLASS_MAP, BZ_BOOL_ATTRS, readSafeProp } from './row-compiler.js';
import { State } from './state.js';
import { Renderer, BZ_SEMANTIC_CLASS_MAP } from './renderer.js';

// ═══════════════════════════════════════════════════════════════════════
// SERVER-SIDE RENDERING (SSR) — Safe, Byte-Consistent & Memoized
// ═══════════════════════════════════════════════════════════════════════

export { escHtml, escAttr };

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img',
  'input', 'link', 'meta', 'source', 'track', 'wbr'
]);

const _ssrModCache = new WeakMap();

function splitModifiersPure(mods) {
  if (!mods || mods.length === 0) return { classes: [], attrs: '', dynMods: [] };
  const classes = [];
  const attrs = [];
  const dynMods = [];
  let hasDyn = false;

  for (let i = 0; i < mods.length; i++) {
    const mod = String(mods[i]).trim();
    if (!mod) continue;
    if (mod.startsWith('@') || mod.startsWith('bind=') || mod.startsWith('bind:value=') || mod.startsWith('ref=')) {
      continue;
    }
    if (mod.startsWith('class:') || mod[0] === ':') {
      hasDyn = true;
      dynMods.push(mod);
      continue;
    }
    if (mod.includes('=')) {
      const ei = mod.indexOf('=');
      const attr = mod.substring(0, ei).trim();
      let val = mod.substring(ei + 1).trim().replace(/^["']|["']$/g, '');
      if (val.indexOf('{') !== -1) {
        hasDyn = true;
        dynMods.push(mod);
        continue;
      }
      if (attr === 'class') {
        val.split(/\s+/).filter(Boolean).forEach(c => classes.push(c));
        continue;
      }
      if (!isSafeAttrName(attr)) continue;
      if (URL_ATTRS.has(attr.toLowerCase())) val = sanitizeUrl(val);
      attrs.push(` ${attr}="${escAttr(val)}"`);
      continue;
    }
    if (BZ_BOOL_ATTRS.has(mod)) {
      attrs.push(` ${mod}=""`);
      continue;
    }
    classes.push(BZ_CLASS_MAP[mod] || `bz-${mod}`);
  }
  return { classes, attrs: attrs.join(''), dynMods, hasDyn };
}

function getSplitModifiers(mods, getPath) {
  if (!mods || mods.length === 0) return { classStr: '', attrs: '' };
  let base = _ssrModCache.get(mods);
  if (!base) {
    base = splitModifiersPure(mods);
    _ssrModCache.set(mods, base);
  }
  if (!base.hasDyn) {
    if (base._classStr === undefined) {
      base._classStr = base.classes.map(escAttr).join(' ');
    }
    return { classStr: base._classStr, attrs: base.attrs };
  }

  const classes = base.classes.slice();
  let extraAttrs = '';
  for (let i = 0; i < base.dynMods.length; i++) {
    const mod = base.dynMods[i];
    if (mod.startsWith('class:')) {
      const eq = mod.indexOf('=');
      if (eq !== -1) {
        const clsName = mod.slice(6, eq).trim();
        const rawExpr = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        const neg = rawExpr.startsWith('!');
        const k = neg ? rawExpr.slice(1) : rawExpr;
        const truthy = Boolean(getPath(k));
        if (neg ? !truthy : truthy) classes.push(clsName);
      }
    } else if (mod[0] === ':' && mod.includes('=')) {
      const eq = mod.indexOf('=');
      const attr = mod.slice(1, eq).trim();
      if (!isSafeAttrName(attr)) continue;
      const rawExpr = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      const neg = rawExpr.startsWith('!');
      const k = neg ? rawExpr.slice(1) : rawExpr;
      let val = getPath(k);
      if (neg) val = !val;
      if (BZ_BOOL_ATTRS.has(attr) || attr === 'hidden') {
        if (val) extraAttrs += ` ${attr}=""`;
      } else if (val != null && val !== false) {
        let sVal = String(val);
        if (URL_ATTRS.has(attr.toLowerCase())) sVal = sanitizeUrl(sVal);
        extraAttrs += ` ${attr}="${escAttr(sVal)}"`;
      }
    } else if (mod.includes('=')) {
      const eq = mod.indexOf('=');
      const attr = mod.slice(0, eq).trim();
      let rawVal = mod.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      const tpl = Parser.compileTemplate(rawVal);
      if (!tpl.static) {
        let resolved = tpl.parts[0];
        for (let t = 0; t < tpl.keys.length; t++) {
          const v = getPath(tpl.keys[t]);
          resolved += (v !== undefined && v !== null ? String(v) : '') + tpl.parts[t + 1];
        }
        rawVal = resolved;
      }
      if (attr === 'class') {
        rawVal.split(/\s+/).filter(Boolean).forEach(c => classes.push(c));
      } else if (isSafeAttrName(attr)) {
        if (URL_ATTRS.has(attr.toLowerCase())) rawVal = sanitizeUrl(rawVal);
        extraAttrs += ` ${attr}="${escAttr(rawVal)}"`;
      }
    }
  }
  return {
    classStr: classes.map(escAttr).join(' '),
    attrs: base.attrs + extraAttrs
  };
}

function safeArgParse(raw) {
  const s = String(raw).trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  const first = s.charCodeAt(0);
  if (first === 123 || first === 91 || first === 34 || (first >= 48 && first <= 57) || first === 45) {
    try {
      const parsed = safeDestr(s);
      if (parsed !== s || first === 34 || first === 123 || first === 91) return parsed;
    } catch (_) {}
  }
  return s.replace(/^["']|["']$/g, '');
}

export function renderToString(sourceOrAst, initialState) {
  const ast = typeof sourceOrAst === 'string' ? Parser.parse(sourceOrAst) : sourceOrAst;
  const store = Object.assign(Object.create(null), State._store, initialState || {});

  const getPath = (key) => {
    if (!key) return undefined;
    const str = String(key);
    if (str.indexOf('.') === -1) {
      return isUnsafeKeySegment(str)
        ? undefined
        : (Object.prototype.hasOwnProperty.call(store, str) ? store[str] : undefined);
    }
    const parts = str.split('.');
    if (parts.some(isUnsafeKeySegment)) return undefined;
    let v = Object.prototype.hasOwnProperty.call(store, parts[0]) ? store[parts[0]] : undefined;
    for (let p = 1; p < parts.length && v != null; p++) {
      v = readSafeProp(v, parts[p]);
    }
    return v;
  };

  function resolveTpl(str) {
    if (!str) return '';
    if (typeof str !== 'string' || str.indexOf('{') === -1) return escHtml(str);
    const tpl = Parser.compileTemplate(str);
    if (tpl.static) return escHtml(str);
    let out = tpl.parts[0];
    for (let i = 0; i < tpl.keys.length; i++) {
      const v = getPath(tpl.keys[i]);
      out += (v !== undefined && v !== null ? escHtml(String(v)) : '') + tpl.parts[i + 1];
    }
    return out;
  }

  function renderChildrenStr(children) {
    if (!children || !children.length) return '';
    const parts = [];
    for (let idx = 0; idx < children.length; idx++) {
      const n = children[idx];
      if (!n) continue;
      if (n.type === 'if') {
        const branches = [n];
        let elseN = null, consumed = 0;
        for (let k = idx + 1; k < children.length; k++) {
          const s = children[k];
          if (s.type === 'elif') { branches.push(s); consumed++; }
          else if (s.type === 'else') { elseN = s; consumed++; break; }
          else break;
        }
        let done = false;
        for (let b = 0; b < branches.length && !done; b++) {
          const br = branches[b];
          let truthy = Boolean(getPath(br.conditionKey));
          if (br.negate) truthy = !truthy;
          if (truthy) {
            parts.push(`<div class="bz-if">${renderChildrenStr(br.children)}</div>`);
            done = true;
          }
        }
        if (!done && elseN) parts.push(`<div class="bz-if bz-else">${renderChildrenStr(elseN.children)}</div>`);
        if (!done && !elseN) parts.push(`<div class="bz-if" style="display:none"></div>`);
        idx += consumed;
        continue;
      }
      if (n.type === 'elif') {
        let truthy = Boolean(getPath(n.conditionKey));
        if (n.negate) truthy = !truthy;
        parts.push(truthy ? `<div class="bz-if">${renderChildrenStr(n.children)}</div>` : `<div class="bz-if" style="display:none"></div>`);
        continue;
      }
      if (n.type === 'else') {
        parts.push(`<div class="bz-if bz-else">${renderChildrenStr(n.children)}</div>`);
        continue;
      }
      parts.push(renderNodeStr(n));
    }
    return parts.join('');
  }

  function renderComponentStr(node) {
    const def = Parser._components[node.name];
    const sm = getSplitModifiers(node.modifiers, getPath);
    const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
    const compCls = `bz-component bz-${escAttr(node.name.toLowerCase())}${sm.classStr ? ' ' + sm.classStr : ''}`;

    if (!def || !def.children) {
      const text = node.text ? resolveTpl(node.text) : '';
      return `<div${idAttr} class="${compCls}"${sm.attrs}>${text}${renderChildrenStr(node.children)}</div>`;
    }

    const props = Object.create(null);
    const params = def.params || [];
    const args = node.args || [];
    const positional = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const eq = a.indexOf('=');
      if (eq > 0 && /^[A-Za-z_]\w*$/.test(a.slice(0, eq).trim())) {
        const k = a.slice(0, eq).trim();
        if (!isUnsafeKeySegment(k)) props[k] = safeArgParse(a.slice(eq + 1));
      } else {
        positional.push(safeArgParse(a));
      }
    }
    params.forEach((p, idx) => {
      if (!isUnsafeKeySegment(p) && !(p in props) && idx < positional.length) props[p] = positional[idx];
    });
    if (params.length && !isUnsafeKeySegment(params[0]) && !(params[0] in props) && node.text != null) {
      props[params[0]] = node.text;
    }

    const rep = (s) => {
      if (typeof s !== 'string' || s.indexOf('{') === -1) return s;
      const tpl = Parser.compileTemplate(s);
      if (tpl.static) return s;
      let out = tpl.parts[0];
      for (let i = 0; i < tpl.keys.length; i++) {
        const k = tpl.keys[i];
        out += (k in props ? String(props[k]) : '{' + k + '}') + tpl.parts[i + 1];
      }
      return out;
    };

    const interp = (n) => {
      if (!n) return n;
      const c = Object.assign({}, n);
      if (typeof c.text === 'string') c.text = rep(c.text);
      if (typeof c.target === 'string') c.target = rep(c.target);
      if (typeof c.conditionKey === 'string') c.conditionKey = rep(c.conditionKey);
      if (typeof c.listKey === 'string') c.listKey = rep(c.listKey);
      if (Array.isArray(c.args)) c.args = c.args.map(rep);
      if (Array.isArray(c.modifiers)) c.modifiers = c.modifiers.map(rep);
      if (Array.isArray(c.children)) c.children = c.children.map(interp);
      return c;
    };

    const expanded = [];
    for (let i = 0; i < def.children.length; i++) {
      const child = def.children[i];
      if (child.type === 'slot') {
        (node.children || []).forEach(sc => expanded.push(sc));
      } else {
        expanded.push(interp(child));
      }
    }

    return `<div${idAttr} class="${compCls}"${sm.attrs}>${renderChildrenStr(expanded)}</div>`;
  }

  function renderNodeStr(node) {
    if (!node) return '';
    switch (node.type) {
      case 'theme': case 'seo': case 'schema': case 'aeo': case 'geo':
      case 'app': case 'state': case 'style': case 'def': case 'slot':
      case 'portal':
        return '';
      case 'component':
        return renderComponentStr(node);
      case 'error': {
        const text = node.text ? resolveTpl(node.text) : '';
        return `<div class="bz-alert bz-alert-danger" role="alert">${text}${renderChildrenStr(node.children)}</div>`;
      }
      case 'nav': {
        const sm = getSplitModifiers(node.modifiers, getPath);
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const cls = sm.classStr ? `bz-nav ${sm.classStr}` : 'bz-nav';
        let h = `<nav${idAttr} class="${cls}"${sm.attrs}>`;
        if (node.text) h += `<div class="bz-nav-brand">${escHtml(node.text)}</div>`;
        h += `<div class="bz-nav-links">${renderChildrenStr(node.children)}</div>`;
        h += `<button type="button" class="bz-nav-hamburger" aria-label="Toggle navigation" aria-expanded="false"><span></span><span></span><span></span></button>`;
        h += `</nav>`;
        return h;
      }
      case 'section': {
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-section ${sm.classStr}` : 'bz-section';
        return `<section${idAttr} class="${cls}"${sm.attrs}>${renderChildrenStr(node.children)}</section>`;
      }
      case 'footer': {
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-footer ${sm.classStr}` : 'bz-footer';
        return `<footer${idAttr} class="${cls}"${sm.attrs}>${renderChildrenStr(node.children)}</footer>`;
      }
      case 'header': {
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-header ${sm.classStr}` : 'bz-header';
        return `<header${idAttr} class="${cls}"${sm.attrs}>${renderChildrenStr(node.children)}</header>`;
      }
      case 'main': {
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-main ${sm.classStr}` : 'bz-main';
        return `<main${idAttr} class="${cls}"${sm.attrs}>${renderChildrenStr(node.children)}</main>`;
      }
      case 'card': {
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-card ${sm.classStr}` : 'bz-card';
        const text = node.text ? resolveTpl(node.text) : '';
        return `<div${idAttr} class="${cls}"${sm.attrs}>${text}${renderChildrenStr(node.children)}</div>`;
      }
      case 'button': {
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-btn ${sm.classStr}` : 'bz-btn';
        const text = node.text ? resolveTpl(node.text) : '';
        return `<button${idAttr} class="${cls}"${sm.attrs}>${text}${renderChildrenStr(node.children)}</button>`;
      }
      case 'link': {
        const rawT = node.target ? String(node.target) : '#';
        const t = rawT.startsWith('#') || rawT.startsWith('/') || rawT.startsWith('http') ? rawT : '#' + rawT;
        const href = sanitizeUrl(t);
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const cls = sm.classStr ? `bz-nav-link ${sm.classStr}` : 'bz-nav-link';
        return `<a${idAttr} href="${escAttr(href)}" class="${cls}"${sm.attrs}>${escHtml(node.text || '')}</a>`;
      }
      case 'virtual-each': {
        const sm = getSplitModifiers(node.modifiers, getPath);
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const cls = sm.classStr ? `bz-each bz-virtual-each ${sm.classStr}` : 'bz-each bz-virtual-each';
        const rawItems = getPath(node.listKey) || [];
        const itemHeight = node.itemHeight || 40;
        const totalHeight = (Array.isArray(rawItems) ? rawItems.length : 0) * itemHeight;
        const initialCount = Math.min(Array.isArray(rawItems) ? rawItems.length : 0, Math.ceil((node.containerHeight || 400) / itemHeight) + (node.overscan || 3));
        const slice = Array.isArray(rawItems) ? rawItems.slice(0, initialCount) : [];
        let h = `<div${idAttr} class="${cls}" style="position:relative;overflow-y:auto;"${sm.attrs}>`;
        h += `<div class="bz-virtual-phantom" style="position:absolute;top:0;left:0;width:100%;height:${totalHeight}px;pointer-events:none;z-index:-1;visibility:hidden;"></div>`;
        h += `<div class="bz-virtual-content" style="position:absolute;top:0;left:0;width:100%;transform:translateY(0px);will-change:transform;">`;
        if (Array.isArray(slice) && slice.length > 0) {
          if (Renderer.isStaticRowTemplate(node.children, node.itemVar)) {
            const serializer = node._bzSsrSerializer || (node._bzSsrSerializer = Renderer.compileRowSerializer(node.children, node.itemVar, node.keyProp || 'id', { withKeys: false }));
            h += serializer.render(slice, 0).html;
          } else {
            for (let i = 0; i < slice.length; i++) {
              const item = slice[i];
              (node.children || []).forEach(child => {
                h += renderNodeStr(Renderer.interpolateItemNode(child, node.itemVar, item, i));
              });
            }
          }
        }
        h += `</div></div>`;
        return h;
      }
      case 'each': {
        const sm = getSplitModifiers(node.modifiers, getPath);
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const cls = sm.classStr ? `bz-each ${sm.classStr}` : 'bz-each';
        const rawItems = getPath(node.listKey) || [];
        const isTable = (node.children && node.children.length === 1 && (node.children[0].tag === 'tr' || node.children[0].type === 'tr'));
        const wrapTag = isTable ? 'tbody' : 'div';
        let h = `<${wrapTag}${idAttr} class="${cls}"${sm.attrs}>`;
        if (Array.isArray(rawItems) && rawItems.length > 0) {
          if (Renderer.isStaticRowTemplate(node.children, node.itemVar)) {
            const serializer = node._bzSsrSerializer || (node._bzSsrSerializer = Renderer.compileRowSerializer(node.children, node.itemVar, node.keyProp || 'id', { withKeys: false }));
            h += serializer.render(rawItems, 0).html;
          } else {
            for (let i = 0; i < rawItems.length; i++) {
              const item = rawItems[i];
              (node.children || []).forEach(child => {
                h += renderNodeStr(Renderer.interpolateItemNode(child, node.itemVar, item, i));
              });
            }
          }
        }
        h += `</${wrapTag}>`;
        return h;
      }
      case 'if': {
        let truthy = Boolean(getPath(node.conditionKey));
        if (node.negate) truthy = !truthy;
        return truthy ? `<div class="bz-if">${renderChildrenStr(node.children)}</div>` : `<div class="bz-if" style="display:none"></div>`;
      }
      case 'elif': {
        let truthy = Boolean(getPath(node.conditionKey));
        if (node.negate) truthy = !truthy;
        return truthy ? `<div class="bz-if">${renderChildrenStr(node.children)}</div>` : `<div class="bz-if" style="display:none"></div>`;
      }
      case 'else':
        return `<div class="bz-if bz-else">${renderChildrenStr(node.children)}</div>`;
      default: {
        const rawTag = node.tag || node.type || 'div';
        const tag = isSafeTagName(rawTag) ? rawTag : 'div';
        const idAttr = node.id ? ` id="${escAttr(node.id)}"` : '';
        const sm = getSplitModifiers(node.modifiers, getPath);
        const sem = BZ_SEMANTIC_CLASS_MAP[tag];
        const fullCls = sem ? (sm.classStr ? `${sem} ${sm.classStr}` : sem) : sm.classStr;
        const clsAttr = fullCls ? ` class="${fullCls}"` : '';
        if (VOID_TAGS.has(tag)) return `<${tag}${idAttr}${clsAttr}${sm.attrs}>`;
        const text = node.text != null ? resolveTpl(node.text) : '';
        return `<${tag}${idAttr}${clsAttr}${sm.attrs}>${text}${renderChildrenStr(node.children)}</${tag}>`;
      }
    }
  }

  return renderChildrenStr(ast);
}
