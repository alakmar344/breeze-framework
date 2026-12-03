// Lightweight HTML entity decoder for standalone browser UMD builds.
// Full RFC entity decoding via `he` is preserved directly in `breeze.mjs` and `breeze.cjs`.
const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  colon: ':',
  tab: '\t',
  newline: '\n',
  sol: '/',
  bsol: '\\',
  lpar: '(',
  rpar: ')'
};

export function decode(str) {
  if (!str || typeof str !== 'string' || str.indexOf('&') === -1) return str;
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);?/gi, (m, code) => {
    const low = code.toLowerCase();
    if (low[0] === '#') {
      const cp = low[1] === 'x' ? parseInt(low.slice(2), 16) : parseInt(low.slice(1), 10);
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        try {
          return String.fromCodePoint(cp);
        } catch (_) {
          return m;
        }
      }
      return m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, low) ? NAMED[low] : m;
  });
}

export default { decode };
