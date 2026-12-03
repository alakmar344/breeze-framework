# Security Architecture & Hardening Guide (v2.5.0)

Breeze v2.5.0 adopts defense-in-depth across template parsing, attribute binding, SSR output, DOM updates, HTTP requests, CLI static serving, and JSON/URL validation. Instead of custom regex sanitizers, Breeze delegates high-risk parsing and sanitization boundaries to vetted libraries (`dompurify`, `xss`, `@braintree/sanitize-url`, `he`, `escape-html`, `destr`, `ufo`).

## 1. Threat Model & Patches

| Vector | Defense | Implementation |
| :--- | :--- | :--- |
| **Entity-Encoded / Obfuscated Pseudo-Protocol URLs** | HTML entities decoded before scheme validation (`&#106;avascript:`, `java&#x09;script:`, `javascript&colon;`, `data:text/html`). Blocked URLs resolve to `'about:blank'`. | [`src/core/config.js`](../src/core/config.js) (`he` / entity decoder + `@braintree/sanitize-url` + `ufo`) |
| **HTML / DOM XSS Injection** | `Breeze.sanitizeHtml()` uses browser `DOMPurify` (self-tested against DOM edge cases) with `xss` (`filterXSS`) fallback for SSR & non-DOM runtimes. `Breeze.setSafeHTML(el, html)` prefers the native Sanitizer API `el.setHTML()` first, falling back to `sanitizeHtml()`. | [`src/core/config.js`](../src/core/config.js), [`src/core/router.js`](../src/core/router.js) |
| **Inline Event Handlers & `srcdoc`** | `isSafeAttrName()` rejects `on*` event attributes (`onclick`, `onerror`, `onload`, etc.) and `srcdoc` across SSR, row compiler, parser, and DOM renderer. `isSafeTagName()` replaces dangerous tags (`<script>`, `<iframe>`, `<object>`, `<embed>`, `<base>`) when rendering untrusted names. | [`src/core/config.js`](../src/core/config.js), [`src/core/parser.js`](../src/core/parser.js), [`src/core/renderer.js`](../src/core/renderer.js), [`src/core/ssr.js`](../src/core/ssr.js) |
| **Prototype Pollution (`__proto__`, `constructor`, `prototype`)** | `isUnsafeKeySegment()` guards every dotted path write/read in `State.set()`, `State.get()`, `State.getPath()`, `Context`, `Refs`, `I18n`, `Forms.createForm`, template interpolation, and `BreezeHttp` headers/queries. JSON payloads are parsed with `destr.safeDestr()`. | [`src/core/state.js`](../src/core/state.js), [`src/core/row-compiler.js`](../src/core/row-compiler.js), [`src/http/index.js`](../src/http/index.js) |
| **JSON Hijacking & Header Injection (HTTP)** | `breeze-http` strips Google/Angular `)]}',\n` XSSI prefixes safely, rejects `__proto__` JSON payloads (`code: 'PARSE'`), rejects `javascript:`/`vbscript:` request URLs (`code: 'SECURITY'`), and strips CRLF/NUL characters from request/auth headers. | [`src/http/index.js`](../src/http/index.js) |
| **Path & Symlink Traversal (`breeze dev` / `serve`)** | `safeResolvePath()` decodes paths safely, strips NUL bytes, checks lexical bounds, and verifies `fs.realpathSync()` containment so symlinks cannot escape the served directory. Dev/serve responses attach `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, and `Cross-Origin-Opener-Policy`. | [`breeze-cli.js`](../breeze-cli.js) |

## 2. Public Security APIs

```js
import { sanitizeUrl, sanitizeHtml, setSafeHTML } from 'breeze-framework';

// Neutralize obfuscated URLs safely
sanitizeUrl('&#106;avascript:alert(1)'); // => 'about:blank'
sanitizeUrl('https://breeze.dev/docs');  // => 'https://breeze.dev/docs'

// Sanitize rich HTML strings safely in SSR or client
const clean = sanitizeHtml('<p>Hello</p><script>steal()</script><img src=x onerror=alert(1)>');

// Assign untrusted HTML to a DOM element (native el.setHTML() -> DOMPurify -> xss)
setSafeHTML(containerEl, userHtml);
```

## 3. Verification

Run the security & interop suite plus dependency audit at any time:

```bash
node --test test/security-and-interop.test.js
npm audit
```
