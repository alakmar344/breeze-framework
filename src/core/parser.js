import { LRUCache } from 'lru-cache';
import { safeDestr } from 'destr';
import { hash as _ohash } from 'ohash';
import { isSafeTagName, isUnsafeKeySegment, BZ_CLASS_MAP } from './config.js';

// ═══════════════════════════════════════════════════════════════════════
// PARSER — Converts .breeze source text into an Abstract Syntax Tree
// ═══════════════════════════════════════════════════════════════════════

const _astCache = new LRUCache({ max: 500 });
const _tplMemoCache = new LRUCache({ max: 2000 });

function safeParseJsonLike(raw) {
  const s = String(raw).trim();
  if (!s) return '';
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  const first = s.charCodeAt(0);
  // Only invoke safeDestr when it looks like JSON array/object/quoted string/number
  if (first === 123 || first === 91 || first === 34 || (first >= 48 && first <= 57) || first === 45) {
    try {
      const parsed = safeDestr(s);
      if (parsed !== s || first === 34 || first === 123 || first === 91) {
        return parsed;
      }
    } catch (_) {}
  }
  return s.replace(/^["']|["']$/g, '');
}

export const Parser = {
  _components: Object.create(null),
  _cache: _astCache,
  _cacheLimit: 500,
  _diagnostics: [],
  _tplMemo: _tplMemoCache,
  _tplMemoLimit: 2000,

  _warn(msg, line) {
    this._diagnostics.push({ message: msg, line: line || null });
    if (this._diagnostics.length > 200) this._diagnostics.shift();
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[Breeze] ' + msg);
    }
  },

  clearCache() {
    this._cache.clear();
    this._tplMemo.clear();
    this._diagnostics = [];
  },

  getDiagnostics() {
    return this._diagnostics.slice();
  },

  compileTemplate(str) {
    if (!str || typeof str !== 'string' || str.indexOf('{') === -1) {
      return { parts: [str], keys: [], static: true };
    }
    const cached = this._tplMemo.get(str);
    if (cached !== undefined) return cached;
    const parts = [];
    const keys = [];
    let last = 0;
    const re = /\{([\w.$-]+)\}/g;
    let m;
    while ((m = re.exec(str)) !== null) {
      parts.push(str.slice(last, m.index));
      keys.push(m[1]);
      last = m.index + m[0].length;
    }
    parts.push(str.slice(last));
    const tpl = { parts, keys, static: keys.length === 0 };
    this._tplMemo.set(str, tpl);
    return tpl;
  },

  renderCompiled(tpl, lookup) {
    if (!tpl || tpl.static) return tpl ? tpl.parts[0] : '';
    let out = tpl.parts[0];
    for (let i = 0; i < tpl.keys.length; i++) {
      const v = lookup(tpl.keys[i]);
      out += (v !== undefined && v !== null ? String(v) : '') + tpl.parts[i + 1];
    }
    return out;
  },

  _hashString(str) {
    return _ohash(str);
  },

  _getPersistedAST(hash) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem('bz_ast_' + hash);
        if (raw) {
          const parsed = safeDestr(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch (_) {}
    return null;
  },

  _setPersistedAST(hash, ast) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('bz_ast_' + hash, JSON.stringify(ast));
      }
    } catch (_) {}
  },

  parse(source, opts) {
    if (!source) return [];
    const useCache = !(opts && opts.noCache) && source.length < 500000;
    let hash = null;
    if (useCache) {
      const hit = this._cache.get(source);
      if (hit !== undefined) return hit;
      hash = this._hashString(source);
      const persisted = this._getPersistedAST(hash);
      if (persisted) {
        this._cache.set(source, persisted);
        return persisted;
      }
    }

    const normalized = source.indexOf('\r') === -1
      ? source
      : source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n');
    const root = [];
    const stack = [{ children: root, indent: -1 }];
    let i = 0;

    while (i < lines.length) {
      const rawLine = lines[i];
      let spaces = 0;
      let j = 0;
      let tabDetected = false;
      const len = rawLine.length;

      while (j < len) {
        const ch = rawLine.charCodeAt(j);
        if (ch === 32) {
          spaces++;
        } else if (ch === 9) {
          spaces += 2;
          tabDetected = true;
        } else {
          break;
        }
        j++;
      }

      if (j === len) {
        i++;
        continue;
      }

      const c0 = rawLine.charCodeAt(j);
      const c1 = j + 1 < len ? rawLine.charCodeAt(j + 1) : 0;
      if ((c0 === 47 && c1 === 47) || (c0 === 35 && c1 === 35)) {
        i++;
        continue;
      }

      if (tabDetected) {
        Parser._warn(
          `Line ${i + 1}: tab indentation detected. Breeze uses 2 spaces per ` +
          `level — tabs were expanded to 2 spaces; please convert to spaces.`,
          i + 1
        );
      }

      if (spaces % 2 !== 0) {
        Parser._warn(
          `Line ${i + 1}: odd indentation (${spaces} spaces). Breeze uses 2 spaces per ` +
          `level — rounding down to level ${Math.floor(spaces / 2)}.`,
          i + 1
        );
      }
      const indent = Math.floor(spaces / 2);
      const trimmed = rawLine.slice(j).trimEnd();
      const isDirective = c0 === 64; // '@'

      // ── Block directives: @theme, @seo, @schema, @aeo, @geo { key: value ... }
      if (isDirective && (
        trimmed.startsWith('@theme') ||
        trimmed.startsWith('@seo') ||
        trimmed.startsWith('@schema') ||
        trimmed.startsWith('@aeo') ||
        trimmed.startsWith('@geo')
      )) {
        const blockMatch = trimmed.match(/^@(theme|seo|schema|aeo|geo)\b/);
        if (blockMatch) {
          const blockType = blockMatch[1];
          const openBrace = trimmed.indexOf('{');
          if (openBrace === -1) {
            Parser._warn(`Line ${i + 1}: @${blockType} must open a block with "{" on the same line.`, i + 1);
          }
          const blockNode = { type: blockType, props: Object.create(null) };
          const closeBrace = openBrace !== -1 ? trimmed.indexOf('}', openBrace + 1) : -1;

          // Support single-line blocks e.g. @theme { primary: #0266d6; bg: #0b0f19 }
          if (openBrace !== -1 && closeBrace !== -1) {
            const inner = trimmed.slice(openBrace + 1, closeBrace).trim();
            if (inner) {
              inner.split(';').forEach(pair => {
                const ci = pair.indexOf(':');
                if (ci !== -1) {
                  const k = pair.slice(0, ci).trim();
                  if (k && !isUnsafeKeySegment(k)) {
                    blockNode.props[k] = safeParseJsonLike(pair.slice(ci + 1));
                  }
                }
              });
            }
            root.push(blockNode);
            i++;
            continue;
          }

          const blockStart = i;
          let closed = false;
          i++;
          while (i < lines.length) {
            const tl = lines[i].trim();
            if (tl === '}') { i++; closed = true; break; }
            if (tl && !tl.startsWith('//') && !tl.startsWith('##')) {
              const ci = tl.indexOf(':');
              if (ci !== -1) {
                const k = tl.substring(0, ci).trim();
                if (k && !isUnsafeKeySegment(k)) {
                  blockNode.props[k] = safeParseJsonLike(tl.substring(ci + 1));
                }
              }
            }
            i++;
          }
          if (!closed) {
            Parser._warn(`Line ${blockStart + 1}: @${blockType} block is missing a closing "}".`, blockStart + 1);
          }
          root.push(blockNode);
          continue;
        }
      }

      // ── Component Definition: @def ComponentName(prop1, prop2) ─────
      if (isDirective && (trimmed.startsWith('@def') || trimmed.startsWith('@component'))) {
        const compM = trimmed.match(/@(def|component)\s+([A-Z]\w*)(?:\(([^)]*)\))?/);
        if (compM) {
          const compName = compM[2];
          const rawProps = compM[3] ? compM[3].split(',').map(s => s.trim()).filter(Boolean) : [];
          const compNode = {
            type: 'def',
            name: compName,
            params: rawProps,
            children: [],
            indent
          };
          Parser._components[compName] = compNode;
          while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
            stack.pop();
          }
          const parent = stack[stack.length - 1];
          if (!parent.children) parent.children = [];
          parent.children.push(compNode);
          stack.push({ children: compNode.children, indent });
          i++;
          continue;
        }
      }

      while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
        stack.pop();
      }

      const parent = stack[stack.length - 1];
      const node = Parser.parseLine(trimmed, indent);

      if (node) {
        if (!parent.children) parent.children = [];
        parent.children.push(node);
        if (Array.isArray(node.children)) {
          stack.push({ children: node.children, indent });
        }
      }

      i++;
    }

    if (useCache) {
      this._cache.set(source, root);
      if (hash) this._setPersistedAST(hash, root);
    }
    return root;
  },

  parseLine(content, indent) {
    return content.startsWith('@')
      ? Parser.parseDirective(content, indent)
      : Parser.parseElement(content, indent);
  },

  parseDirective(content, indent) {
    if (content.startsWith('@app')) {
      return { type: 'app', text: Parser.extractQuoted(content), children: [], indent };
    }

    if (content.startsWith('@nav')) {
      return {
        type: 'nav', tag: 'nav',
        text: Parser.extractQuoted(content),
        modifiers: Parser.extractModifiers(content),
        children: [], indent
      };
    }

    if (content.startsWith('@section')) {
      return {
        type: 'section', tag: 'section',
        id: Parser.extractId(content),
        text: Parser.extractQuoted(content),
        modifiers: Parser.extractModifiers(content),
        children: [], indent
      };
    }

    if (content.startsWith('@footer')) {
      return {
        type: 'footer', tag: 'footer',
        text: Parser.extractQuoted(content),
        modifiers: Parser.extractModifiers(content),
        children: [], indent
      };
    }

    if (content.startsWith('@header')) {
      return {
        type: 'header', tag: 'header',
        text: Parser.extractQuoted(content),
        modifiers: Parser.extractModifiers(content),
        children: [], indent
      };
    }

    if (content.startsWith('@main')) {
      return {
        type: 'main', tag: 'main',
        text: Parser.extractQuoted(content),
        modifiers: Parser.extractModifiers(content),
        children: [], indent
      };
    }

    if (content.startsWith('@state')) {
      const m = content.match(/@state\s+(\w+)\s*=\s*(.+)/);
      if (m) {
        const key = m[1];
        if (isUnsafeKeySegment(key)) {
          Parser._warn(`Refusing unsafe @state key "${key}".`);
          return null;
        }
        return { type: 'state', key, value: safeParseJsonLike(m[2]), indent };
      }
      Parser._warn(`Malformed @state: "${content}". Expected: @state name = value`);
      return null;
    }

    if (content.startsWith('@style')) {
      return { type: 'style', text: Parser.extractQuoted(content), indent };
    }

    if (content.startsWith('@slot')) {
      return { type: 'slot', indent };
    }

    if (content.startsWith('@error')) {
      return {
        type: 'error',
        text: Parser.extractQuoted(content),
        children: [],
        indent
      };
    }

    if (content.startsWith('@portal')) {
      const m = content.match(/@portal\s+([^\s\[]+)/);
      return {
        type: 'portal',
        target: m ? m[1].replace(/^["']|["']$/g, '') : 'body',
        children: [],
        indent
      };
    }

    if (content.startsWith('@virtual')) {
      const m = content.match(/@virtual(?:-|\s+)(?:(?:each|for)\s+)?([\w$-]+)\s+in\s+([\w.$-]+)/);
      if (m) {
        const mods = Parser.extractModifiers(content);
        let keyProp = 'id';
        let itemHeight = 40;
        let overscan = 3;
        let containerHeight = null;
        for (let k = 0; k < mods.length; k++) {
          const mod = mods[k];
          if (mod.startsWith('key=')) {
            keyProp = mod.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
          } else if (mod.startsWith('height=')) {
            const hVal = parseFloat(mod.split('=')[1]);
            if (!isNaN(hVal) && hVal > 0) itemHeight = hVal;
          } else if (mod.startsWith('overscan=')) {
            const oVal = parseInt(mod.split('=')[1], 10);
            if (!isNaN(oVal) && oVal >= 0) overscan = oVal;
          } else if (mod.startsWith('containerHeight=')) {
            const chVal = parseFloat(mod.split('=')[1]);
            if (!isNaN(chVal) && chVal > 0) containerHeight = chVal;
          }
        }
        return {
          type: 'virtual-each',
          itemVar: m[1],
          listKey: m[2],
          keyProp,
          itemHeight,
          overscan,
          containerHeight,
          modifiers: mods,
          children: [],
          indent
        };
      }
      Parser._warn(`Malformed @virtual each: "${content}". Expected: @virtual each item in listKey [height=40, overscan=3]`);
      return null;
    }

    if (content.startsWith('@each') || content.startsWith('@for')) {
      const m = content.match(/@(each|for)\s+([\w$-]+)\s+in\s+([\w.$-]+)/);
      if (m) {
        if (m[1] === 'for') {
          Parser._warn(`"@for" is a deprecated alias for "@each" — use "@each ${m[2]} in ${m[3]}" instead. (Both work; @each is canonical.)`);
        }
        const mods = Parser.extractModifiers(content);
        let keyProp = 'id';
        for (let k = 0; k < mods.length; k++) {
          if (mods[k].startsWith('key=')) {
            keyProp = mods[k].split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
          }
        }
        return {
          type: 'each',
          itemVar: m[2],
          listKey: m[3],
          keyProp,
          modifiers: mods,
          children: [],
          indent
        };
      }
      Parser._warn(`Malformed @each: "${content}". Expected: @each item in listKey`);
      return null;
    }

    if (content.startsWith('@if')) {
      const m = content.match(/@if\s+(!?)([\w.]+)/);
      if (m) {
        return {
          type: 'if',
          negate: m[1] === '!',
          conditionKey: m[2],
          children: [],
          indent
        };
      }
      Parser._warn(`Malformed @if: "${content}". Expected: @if conditionKey or @if !conditionKey`);
      return null;
    }

    if (content.startsWith('@elif') || content.startsWith('@elseif')) {
      const m = content.match(/@(elif|elseif)\s+(!?)([\w.]+)/);
      if (m) {
        if (m[1] === 'elseif') {
          Parser._warn(`"@elseif" is a deprecated alias for "@elif" — use "@elif ${m[2]}${m[3]}" instead. (Both work; @elif is canonical.)`);
        }
        return {
          type: 'elif',
          negate: m[2] === '!',
          conditionKey: m[3],
          children: [],
          indent
        };
      }
      return null;
    }

    if (content.startsWith('@else')) {
      return { type: 'else', children: [], indent };
    }

    const sp = content.indexOf(' ');
    const directive = sp !== -1 ? content.substring(1, sp) : content.substring(1);
    const rest = sp !== -1 ? content.substring(sp + 1) : '';
    const safeTag = isSafeTagName(directive) ? directive : 'div';
    return {
      type: directive,
      tag: safeTag,
      id: Parser.extractId(rest),
      text: Parser.extractQuoted(rest),
      modifiers: Parser.extractModifiers(rest),
      children: [],
      indent
    };
  },

  parseElement(content, indent) {
    if (/^link(?:\s|\[|"|')/.test(content) || content === 'link') {
      return {
        type: 'link', tag: 'a',
        id: Parser.extractId(content),
        text: Parser.extractQuoted(content),
        target: Parser.extractArrowTarget(content),
        modifiers: Parser.extractModifiers(content),
        children: [], indent
      };
    }

    let fwEnd = 0;
    while (fwEnd < content.length) {
      const c = content.charCodeAt(fwEnd);
      if (c === 32 || c === 91 || c === 40 || c === 34 || c === 39) break;
      fwEnd++;
    }
    const firstWord = fwEnd === content.length ? content : content.slice(0, fwEnd);
    if (/^[A-Z]\w*$/.test(firstWord)) {
      return {
        type: 'component',
        name: firstWord,
        id: Parser.extractId(content),
        text: Parser.extractQuoted(content),
        args: Parser.extractParenArgs(content),
        modifiers: Parser.extractModifiers(content),
        children: [],
        indent
      };
    }

    const head = firstWord;
    let tag = head;
    let id = Parser.extractId(content);
    const dotClasses = [];

    if (head && (head.includes('.') || head.includes('#'))) {
      const parts = head.split(/([.#][^.#\s]+)/).filter(Boolean);
      tag = parts[0] || 'div';
      for (let p = 1; p < parts.length; p++) {
        const part = parts[p];
        if (part.startsWith('.')) {
          dotClasses.push(part.slice(1));
        } else if (part.startsWith('#') && !id) {
          id = part.slice(1);
        }
      }
    }

    const rawClean = (tag && !/[^a-zA-Z0-9_-]/.test(tag)) ? tag : (tag.replace(/[^a-zA-Z0-9_-]/g, '') || 'div');
    const tagClean = isSafeTagName(rawClean) ? rawClean : 'div';
    const bracketMods = Parser.extractModifiers(content);
    const dotMods = dotClasses.map(c => `class="${BZ_CLASS_MAP[c] || c}"`);
    const allMods = dotMods.length > 0 ? [...dotMods, ...bracketMods] : bracketMods;

    return {
      type: tagClean, tag: tagClean,
      id,
      text: Parser.extractQuoted(content),
      classes: dotClasses,
      modifiers: allMods,
      children: [], indent
    };
  },

  extractQuoted(str) {
    if (!str) return null;
    const len = str.length;
    const bracketIdx = str.indexOf('[');
    const searchEnd = bracketIdx === -1 ? len : bracketIdx;
    const q1 = str.indexOf('"');
    const q2 = str.indexOf("'");
    if ((q1 === -1 || q1 >= searchEnd) && (q2 === -1 || q2 >= searchEnd)) return null;

    let quoteChar = 34;
    let startIdx = q1;
    if (q1 === -1 || (q2 !== -1 && q2 < q1)) {
      quoteChar = 39;
      startIdx = q2;
    }
    if (startIdx >= searchEnd) return null;

    let escaped = false;
    for (let i = startIdx + 1; i < len; i++) {
      const code = str.charCodeAt(i);
      if (code === 92) {
        escaped = !escaped;
      } else if (code === quoteChar && !escaped) {
        return str.slice(startIdx + 1, i);
      } else {
        escaped = false;
      }
    }
    return null;
  },

  // Scan for #id OUTSIDE quotes and BEFORE '[' modifier blocks so text like
  // `p "Issue #42"` does NOT wrongly get id="42".
  extractId(str) {
    if (!str) return null;
    const bracket = str.indexOf('[');
    const searchEnd = bracket === -1 ? str.length : bracket;
    let inSingle = false;
    let inDouble = false;
    let escaped = false;

    for (let i = 0; i < searchEnd; i++) {
      const c = str.charCodeAt(i);
      if (escaped) { escaped = false; continue; }
      if (c === 92) { escaped = true; continue; }
      if (c === 34 && !inSingle) { inDouble = !inDouble; continue; }
      if (c === 39 && !inDouble) { inSingle = !inSingle; continue; }
      if (!inSingle && !inDouble && c === 35) { // '#'
        let end = i + 1;
        while (end < searchEnd) {
          const ch = str.charCodeAt(end);
          if ((ch >= 48 && ch <= 57) || (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 95 || ch === 45) {
            end++;
          } else {
            break;
          }
        }
        if (end > i + 1) return str.slice(i + 1, end);
      }
    }
    return null;
  },

  extractModifiers(str) {
    if (!str) return [];
    // Find first '[' outside quotes
    let start = -1;
    let inS = false, inD = false, esc = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      if (esc) { esc = false; continue; }
      if (ch === 92) { esc = true; continue; }
      if (ch === 34 && !inS) { inD = !inD; continue; }
      if (ch === 39 && !inD) { inS = !inS; continue; }
      if (!inS && !inD && ch === 91) { start = i; break; }
    }
    if (start === -1) return [];
    const end = str.lastIndexOf(']');
    if (end === -1 || end <= start) return [];

    const inner = str.slice(start + 1, end);
    const tokens = [];
    let depth = 0;
    let cur = '';
    let inSingle = false;
    let inDouble = false;

    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      const prev = i > 0 ? inner[i - 1] : '';
      const escaped = prev === '\\';
      if (ch === '"' && !inSingle && !escaped) { inDouble = !inDouble; cur += ch; continue; }
      if (ch === "'" && !inDouble && !escaped) { inSingle = !inSingle; cur += ch; continue; }
      if (inSingle || inDouble) { cur += ch; continue; }
      if (ch === '(' || ch === '{') depth++;
      else if (ch === ')' || ch === '}') depth = depth > 0 ? depth - 1 : 0;
      else if (ch === ',' && depth === 0) {
        const t = cur.trim();
        if (t) tokens.push(t);
        cur = '';
        continue;
      }
      cur += ch;
    }
    const last = cur.trim();
    if (last) tokens.push(last);
    return tokens;
  },

  extractArrowTarget(str) {
    if (!str) return null;
    const m = str.match(/->\s*(#?[\w./-]+)/);
    return m ? m[1] : null;
  },

  splitArgs(inner) {
    const out = [];
    let depth = 0, cur = '', inSingle = false, inDouble = false;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      const prev = i > 0 ? inner[i - 1] : '';
      const escaped = prev === '\\';
      if (ch === '"' && !inSingle && !escaped) { inDouble = !inDouble; cur += ch; continue; }
      if (ch === "'" && !inDouble && !escaped) { inSingle = !inSingle; cur += ch; continue; }
      if (inSingle || inDouble) { cur += ch; continue; }
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = depth > 0 ? depth - 1 : 0;
      else if (ch === ',' && depth === 0) {
        const t = cur.trim();
        if (t) out.push(t);
        cur = '';
        continue;
      }
      cur += ch;
    }
    const last = cur.trim();
    if (last) out.push(last);
    return out;
  },

  extractParenArgs(str) {
    if (!str) return [];
    const bracketIdx = str.indexOf('[');
    const searchEnd = bracketIdx === -1 ? str.length : bracketIdx;
    const openIdx = str.indexOf('(');
    if (openIdx === -1 || openIdx > searchEnd) return [];
    let depth = 0, inSingle = false, inDouble = false;
    for (let i = openIdx; i < str.length; i++) {
      const ch = str[i];
      const prev = i > 0 ? str[i - 1] : '';
      const escaped = prev === '\\';
      if (ch === '"' && !inSingle && !escaped) inDouble = !inDouble;
      else if (ch === "'" && !inDouble && !escaped) inSingle = !inSingle;
      else if (!inSingle && !inDouble) {
        if (ch === '(') depth++;
        else if (ch === ')') {
          depth--;
          if (depth === 0) {
            const inner = str.slice(openIdx + 1, i);
            return Parser.splitArgs(inner);
          }
        }
      }
    }
    return [];
  },

  escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
};
