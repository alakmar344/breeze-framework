/**
 * Breeze Framework v2.5.0 — TypeScript Definitions
 * Ultra-lightweight, security-hardened declarative frontend framework
 */

export interface BreezeSignal<T> {
  value: T;
  peek(): T;
  subscribe(fn: (value: T) => void): () => void;
  /** v2.3: Permanently detach all subscribers and free the reactive node. */
  dispose(): void;
}

// ── HTTP / data layer types ───────────────────────────────────────────
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
export type ResponseType = 'auto' | 'json' | 'text' | 'blob' | 'arrayBuffer' | 'stream' | 'response';

export interface RetryPolicy {
  attempts?: number;
  minDelay?: number;
  maxDelay?: number;
  factor?: number;
  jitter?: boolean;
  methods?: string[];
  statuses?: number[];
  respectRetryAfter?: boolean;
  shouldRetry?: (info: { error: HttpError | null; response: Response | null; attempt: number; ctx: any }) => boolean | Promise<boolean>;
}

export type CacheOption = boolean | number | 'no-store' | 'default' | { ttl?: number; swr?: number; staleWhileRevalidate?: number; key?: string };
export type AuthOption = string | (() => string | null | undefined | Promise<string | null | undefined>) | { header: string; value: string };

export interface RequestOptions {
  params?: Record<string, any> | URLSearchParams | string;
  query?: Record<string, any> | URLSearchParams | string;
  headers?: Record<string, string | null | undefined> | Headers;
  body?: any;
  responseType?: ResponseType;
  timeout?: number;
  retry?: RetryPolicy | number | boolean;
  cache?: CacheOption;
  cacheBust?: boolean;
  dedupe?: boolean;
  signal?: AbortSignal;
  credentials?: RequestCredentials;
  mode?: RequestMode;
  redirect?: RequestRedirect;
  baseURL?: string;
  auth?: AuthOption;
  onUnauthorized?: (ctx: any) => boolean | void | Promise<boolean | void>;
  throwHttpErrors?: boolean;
  raw?: boolean;
  fetch?: typeof fetch;
  meta?: Record<string, any>;
}

export interface HttpClientConfig extends RequestOptions {
  baseURL?: string;
  arrayFormat?: 'repeat' | 'bracket' | 'comma';
  cacheMax?: number;
}

export interface RawResult<T = any> {
  data: T;
  response: Response | null;
  status: number;
  headers: Headers | null;
  fromCache: boolean;
}

export interface Interceptor<T> {
  use(fn: T): number;
  eject(id: number): void;
  clear(): void;
}

export interface HttpClient {
  request<T = any>(method: HttpMethod, url: string, opts?: RequestOptions): Promise<T>;
  get<T = any>(url: string, opts?: RequestOptions): Promise<T>;
  delete<T = any>(url: string, opts?: RequestOptions): Promise<T>;
  head<T = any>(url: string, opts?: RequestOptions): Promise<T>;
  options<T = any>(url: string, opts?: RequestOptions): Promise<T>;
  post<T = any>(url: string, body?: any, opts?: RequestOptions): Promise<T>;
  put<T = any>(url: string, body?: any, opts?: RequestOptions): Promise<T>;
  patch<T = any>(url: string, body?: any, opts?: RequestOptions): Promise<T>;
  interceptors: {
    request: Interceptor<(ctx: any) => any>;
    response: Interceptor<(response: Response, ctx: any) => any>;
    error: Interceptor<(error: HttpError, ctx: any) => any>;
  };
  cache: HttpCache;
  config: HttpClientConfig;
  extend(extra?: HttpClientConfig): HttpClient;
}

export interface HttpCache {
  get(key: string): any;
  set(key: string, data: any, ttl: number, staleTtl?: number): void;
  delete(key: string): boolean;
  clear(): void;
  invalidate(matcher?: string | RegExp | ((key: string) => boolean)): void;
}

export declare class HttpError extends Error {
  name: 'HttpError';
  code: 'HTTP' | 'TIMEOUT' | 'ABORTED' | 'NETWORK' | 'PARSE' | 'SECURITY';
  status: number;
  statusText: string;
  response: Response | null;
  data: any;
  request: { method: string; url: string } | null;
  readonly isHttpError: true;
  readonly timeout: boolean;
  readonly aborted: boolean;
  readonly network: boolean;
}

export interface ResourceOptions<T> {
  initialData?: T;
  immediate?: boolean;
  onError?: (err: any) => void;
}

export interface Resource<T> {
  data: BreezeSignal<T | undefined>;
  error: BreezeSignal<HttpError | null>;
  loading: BreezeSignal<boolean>;
  fetching: BreezeSignal<boolean>;
  refetch(opts?: { reset?: boolean }): Promise<void>;
  abort(): void;
  mutate(next: T | ((prev: T | undefined) => T)): T;
}

export interface BreezeStateController<T> {
  get(): T;
  set(value: T): void;
  watch(callback: (next: T, prev: T) => void): void;
  signal: BreezeSignal<T>;
}

export interface BreezeStore<T> {
  get(): T;
  set(value: T): void;
  watch(callback: (next: T, prev: T) => void): void;
  update(fn: (prev: T) => T): void;
  reset(): void;
}

export interface BreezeScopedStore {
  get<T = any>(key: string): T;
  set<T = any>(key: string, value: T): void;
  getPath(path: string): any;
  getAll(): Record<string, any>;
  watch<T = any>(key: string, fn: (next: T, prev: T) => void): () => void;
  unwatch(key: string, fn: Function): void;
  computed(key: string, deps: string[], fn: (...args: any[]) => any): void;
  push<T = any>(key: string, item: T): void;
  remove(key: string, index: number): void;
  reset(): void;
}

export interface SuspenseHandle<T> {
  state: BreezeSignal<'pending' | 'ready' | 'error'>;
  data: BreezeSignal<T | null>;
  error: BreezeSignal<any>;
  fallback: unknown;
}

export interface AstNode {
  type: string;
  tag?: string;
  id?: string | null;
  text?: string | null;
  args?: string[];
  modifiers?: string[];
  children?: AstNode[];
  indent?: number;
  key?: string;
  value?: any;
  props?: Record<string, any>;
  target?: string | null;
  name?: string;
  params?: string[];
  itemVar?: string;
  listKey?: string;
  keyProp?: string;
  conditionKey?: string;
  negate?: boolean;
}

export interface ProfilerReport {
  renders: number;
  renderTimeMs: number;
  domOps: {
    create: number;
    remove: number;
    move: number;
    text: number;
    attr: number;
  };
  signalUpdates: number;
  keyedDiffs: number;
  heapUsed: string;
}

export interface Profiler {
  recordRender(ms: number): void;
  recordDomOp(type: 'create' | 'remove' | 'move' | 'text' | 'attr'): void;
  recordSignalUpdate(): void;
  recordKeyedDiff(): void;
  getReport(): ProfilerReport;
  reset(): void;
}

export interface Router {
  params: Record<string, string>;
  query: Record<string, string>;
  setMode(mode: 'hash' | 'history'): Router;
  setOutlet(selector: string | null): Router;
  reset(): Router;
  beforeEach(guardFn: (to: string, from: string | null, next: (allow?: boolean | Promise<boolean>) => void) => void | boolean | Promise<boolean>): Router;
  init(): void;
  route(pattern: string, handler: (path: string, params: Record<string, string>, query?: Record<string, string>) => void | string | AstNode[] | Promise<any>): Router;
  navigate(path: string): void;
}

export interface SeoConfig {
  title?: string;
  description?: string;
  keywords?: string;
  author?: string;
  robots?: string;
  canonical?: string;
  image?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogUrl?: string;
  type?: string;
  twitterCard?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
}

export interface AeoConfig {
  summary?: string;
  topics?: string;
  keyPoints?: string;
  speakable?: string | string[];
}

export interface GeoConfig {
  entities?: string;
  facts?: string;
}

export interface ComponentDefinition {
  props?: string[];
  setup?: (context: { props: Record<string, any> }) => Record<string, any>;
  render?: (context: { props: Record<string, any>; children?: AstNode[] }) => HTMLElement | null;
  template?: string;
}

export interface BreezeAPI {
  version: string;
  methods: Record<string, (...args: any[]) => any>;

  // Methods
  method(name: string, fn: (...args: any[]) => any): BreezeAPI;

  // Reactivity & Signals
  signal<T>(initialValue: T): BreezeSignal<T>;
  ref<T>(initialValue: T): BreezeSignal<T>;
  memo<T>(fn: () => T): BreezeSignal<T>;
  computed<T>(fn: () => T): BreezeSignal<T>;
  computed<T>(key: string, deps: string[], fn: (...args: any[]) => T): BreezeAPI;
  effect(fn: () => void): () => void;
  batch<T>(fn: () => T): T;
  schedule(fn: () => void): BreezeAPI;
  tick(): Promise<void>;
  nextTick(fn?: () => void): Promise<void>;

  // Components, Directives & Lifecycle
  component(name: string, def: ComponentDefinition): BreezeAPI;
  directive(name: string, def: { mount(el: Element, value: string): void }): BreezeAPI;
  onMount(fn: (root: Element) => void): BreezeAPI;
  onDestroy(fn: () => void): BreezeAPI;
  onUpdate(fn: (state: Record<string, any>) => void): BreezeAPI;
  onError(fn: (data: any) => void): BreezeAPI;

  // Profiler & Debugger
  profiler: Profiler;
  debug(enable?: boolean): BreezeAPI;

  // SSR & Hydration
  renderToString(sourceOrAst: string | AstNode[], state?: Record<string, any>): string;
  hydrate(sourceOrAst: string | AstNode[], rootSelector?: string | Element): BreezeAPI;

  // App Mount & Boot
  init(sourceUrl: string, rootSelector?: string): Promise<BreezeAPI>;
  mount(source: string, rootSelector?: string | Element): BreezeAPI;
  unmount(rootSelector?: string | Element): BreezeAPI;

  // Reactive State Store
  state<T = any>(key: string, initialValue?: T): BreezeStateController<T>;
  createStore(initial?: Record<string, any>): BreezeScopedStore;
  watch<T = any>(key: string, callback: (next: T, prev: T) => void): () => void;
  unwatch(key: string, callback: Function): BreezeAPI;
  getState<T = any>(key: string): T;
  setState<T = any>(key: string, value: T): BreezeAPI;
  push<T = any>(key: string, item: T): BreezeAPI;
  remove(key: string, index: number): BreezeAPI;

  // SEO, Schema, AEO, GEO
  seo(config: SeoConfig): BreezeAPI;
  schema(data: Record<string, any>): BreezeAPI;
  aeo(config: AeoConfig): BreezeAPI;
  geo(config: GeoConfig): BreezeAPI;

  // Routing
  router: Router;
  route(pattern: string, handler: (path: string, params: Record<string, string>, query?: Record<string, string>) => void | string | AstNode[] | Promise<any>): BreezeAPI;
  navigate(path: string): BreezeAPI;
  outlet(selector: string | null): BreezeAPI;

  // v2 DX: store, context, suspense, portal, forms, i18n, a11y
  store<T = any>(name: string, initial?: T): BreezeStore<T>;
  provide(key: string, value: any): BreezeAPI;
  inject<T = any>(key: string, fallback?: T): T;
  refs: { set(name: string, el: Element | null): void; get(name: string): Element | null; clear(): void };
  refOf(name: string): Element | null;
  suspense<T = any>(promise: Promise<T>, opts?: { fallback?: unknown; onError?: (e: any) => void }): SuspenseHandle<T>;
  portal(children: AstNode[], target: string | Element): { type: 'portal'; children: AstNode[]; target: string | Element };
  errorBoundary<T>(fn: () => T | Promise<T>, fallback: T | ((e: any) => T)): T | Promise<T>;
  transition(el: string | Element, anim: string): BreezeAPI;
  forms: {
    required(v: any): string | null;
    email(v: any): string | null;
    min(len: number): (v: any) => string | null;
    max(len: number): (v: any) => string | null;
    pattern(regex: RegExp, message?: string): (v: any) => string | null;
    validate(value: any, rules: Array<(v: any) => string | null>): string[];
    validateObject(obj: any, schema: Record<string, Array<(v: any) => string | null>>): Record<string, string[]>;
    fromSchema<T = any>(schema: any, data: T): { success: boolean; data: T | null; errors: Record<string, string[]> };
    createForm<T extends Record<string, any> = Record<string, any>>(
      initialValues?: T,
      rulesOrSchema?: any
    ): {
      values: BreezeSignal<T>;
      errors: BreezeSignal<Record<string, string[]>>;
      touched: BreezeSignal<Record<string, boolean>>;
      submitting: BreezeSignal<boolean>;
      dirty: BreezeSignal<boolean>;
      isValid: BreezeSignal<boolean>;
      setField(name: string, val: any): void;
      validate(): boolean;
      handleSubmit(onValid: (values: T) => any): Promise<boolean>;
      reset(): void;
    };
  };
  i18n: {
    locale(l?: string): string;
    add(locale: string, dict: Record<string, string>): void;
    t(key: string, vars?: Record<string, any>): string;
  };
  t(key: string, vars?: Record<string, any>): string;
  a11y: {
    announce(msg: string): void;
    focus(selOrEl: string | Element): void;
    trapFocus(container: Element): () => void;
  };
  announce(msg: string): BreezeAPI;
  codeframe(source: string, line: number): string;
  clearCache(): BreezeAPI;
  selectRow(container: string | Element, key: string | number, activeClass?: string): boolean;

  // Plugins
  plugin(name: string, pluginObj: { install?: (api: BreezeAPI) => void; actions?: Record<string, Function> }): BreezeAPI;

  // DOM Helpers
  query<T extends Element = Element>(selector: string): T | null;
  queryAll<T extends Element = Element>(selector: string): NodeListOf<T>;

  // Event Bus
  on(event: string, handler: (data: any) => void): BreezeAPI;
  off(event: string, handler: (data: any) => void): BreezeAPI;
  emit(event: string, data?: any): BreezeAPI;

  // Web Component & Configuration
  defineElement(tagName: string, template: string | AstNode[], options?: { observedAttributes?: string[]; shadow?: boolean; initialState?: Record<string, any>; connected?: () => void; disconnected?: () => void }): any;
  config: {
    warn: boolean;
    security: {
      sanitizeUrls: boolean;
      blockInlineEventAttrs: boolean;
      blockDangerousTags: boolean;
    };
  };
  sanitizeUrl(url: string): string;
  sanitizeHtml(html: string, options?: { domPurify?: Record<string, any>; xss?: Record<string, any> }): string;
  setSafeHTML(el: Element, html: string, options?: { sanitizer?: any; domPurify?: Record<string, any>; xss?: Record<string, any> }): void;
  reportError(err: Error | unknown, context?: string): void;

  diagnostics: {
    (): Array<{ message: string; line: number | null }>;
    graph(): {
      nodes: Array<{ id: string; type: 'signal' | 'computed' | 'effect'; value: any; label: string }>;
      edges: Array<{ from: string; to: string }>;
      hasCycle: boolean;
      cycles: string[][];
    };
    table(): any[];
    detectCycles(): { hasCycle: boolean; cycles: string[][] };
    /** Clears the graph and enables dev-only reactive-node tracking. */
    reset(): void;
    /** Enable dev-only reactive-node tracking (default: off in production). */
    enable(): boolean;
    /** Disable tracking and release all registered nodes. */
    disable(): boolean;
    /** Whether reactive-node tracking is currently active. */
    isEnabled(): boolean;
  };

  // ── HTTP / data layer ────────────────────────────────────────────────
  // These members are only wired onto the Breeze API object at runtime when
  // breeze-http.js has ALSO been loaded/required alongside breeze.js — the
  // core file only best-effort auto-requires it in Node and silently
  // no-ops in the browser if the <script> tag was omitted. They are typed
  // as optional so `Breeze.http` etc. correctly require a null-check (or an
  // explicit `import 'breeze-framework/http'`-style guard) at compile time
  // instead of type-checking as always-present and throwing at runtime.
  createClient?(config?: HttpClientConfig): HttpClient;
  http?: HttpClient;
  HttpError?: typeof HttpError;
  HttpCache?: new (max?: number) => HttpCache;
  /** Reactive async data source bound to Breeze signals. Requires breeze-http.js. */
  resource?<T = any>(
    fetcher: (ctx: { signal?: AbortSignal; refetch: () => Promise<void> }) => Promise<T>,
    options?: ResourceOptions<T>
  ): Resource<T>;

  // v2.3+: React/Vue/Web-Component interoperability adapters
  adapt: {
    react(tagName: string, component: any, options?: { props?: string[] | Record<string, any>; shadow?: boolean }): string;
    vue(tagName: string, component: any, options?: { props?: string[] | Record<string, any>; shadow?: boolean }): string;
    customElement(tagName: string, targetTagOrClass: string | CustomElementConstructor, options?: { props?: string[] | Record<string, any>; events?: string[]; shadow?: boolean }): string;
    mountReact(component: any, host: Element, props?: Record<string, any>): { update(props: Record<string, any>): void; unmount(): void };
    mountVue(component: any, host: Element, props?: Record<string, any>): { update(props: Record<string, any>): void; unmount(): void };
    list(): Array<{ tag: string; framework: 'react' | 'vue' | 'custom-element' }>;
  };

  // v2.3: Automatic microtask batching controls
  autoBatch(enable?: boolean): BreezeAPI;
  flushSync(): BreezeAPI;

  // Utilities
  fetch(url: string, options?: RequestInit): Promise<any>;
  parse(source: string, opts?: { noCache?: boolean }): AstNode[];
  render(sourceOrAst: string | AstNode | AstNode[], root?: any): any;
  calculateVirtualWindow(opts?: { scrollTop?: number; viewportHeight?: number; totalCount?: number; itemHeight?: number; overscan?: number }): { startIndex: number; endIndex: number; visibleCount: number; totalHeight: number; offsetY: number };
  testing: {
    calculateVirtualWindow(opts?: { scrollTop?: number; viewportHeight?: number; totalCount?: number; itemHeight?: number; overscan?: number }): { startIndex: number; endIndex: number; visibleCount: number; totalHeight: number; offsetY: number };
    renderToString(source: string | AstNode[], state?: Record<string, any>): string;
    parse(source: string, opts?: { noCache?: boolean }): AstNode[];
    splitArgs(inner: string): string[];
    fireAction(action: string, event?: any, el?: any): void;
    isStaticRowTemplate(children: AstNode[], itemVar: string): boolean;
    itemNodeToHtml(node: AstNode, itemVar: string, item: any, index: number, key?: string | number | null): string;
    renderRowsHtml(children: AstNode[], itemVar: string, items: any[], startIdx: number, keyProp: string): { html: string; keys: Array<string | number>; rootTag: string };
    compileRowSerializer(children: AstNode[], itemVar: string, keyProp: string, options?: { withKeys?: boolean }): { rootTag: string; render(items: any[], startIdx?: number): { html: string; keys: Array<string | number>; rootTag: string } };
    compileRowPatcher(children: AstNode[], itemVar: string): (rootEl: any, item: any, index: number) => boolean;
    updateItemDOM(el: any, children: AstNode[], itemVar: string, item: any, index: number): boolean;
  };
  Renderer: any;
}

export const Breeze: BreezeAPI;
export const BreezeAPI: BreezeAPI;
export const devtoolsHook: Window['__BREEZE_DEVTOOLS__'];
export const signal: BreezeAPI['signal'];
export const computed: <T>(fn: () => T, label?: string) => BreezeSignal<T>;
export const effect: (fn: () => void, label?: string) => () => void;
export const batch: BreezeAPI['batch'];
export const enableAutoBatch: () => void;
export const disableAutoBatch: () => void;
export const flushSync: () => void;
export const detectGraphCycles: BreezeAPI['diagnostics']['detectCycles'];
export const createStore: BreezeAPI['createStore'];
export const State: BreezeScopedStore;
export const Parser: any;
export const Renderer: any;
export const Router: Router;
export const renderToString: BreezeAPI['renderToString'];
export const hydrate: (sourceOrAst: string | AstNode[], rootSelector?: string | Element) => any;
export const defineElement: BreezeAPI['defineElement'];
export const adapt: BreezeAPI['adapt'];
export const sanitizeUrl: BreezeAPI['sanitizeUrl'];
export const sanitizeHtml: BreezeAPI['sanitizeHtml'];
export const setSafeHTML: BreezeAPI['setSafeHTML'];
export const reportError: BreezeAPI['reportError'];
export const BreezeConfig: BreezeAPI['config'];
export const Context: any;
export const Refs: BreezeAPI['refs'];
export const Scheduler: any;
export const I18n: BreezeAPI['i18n'];
export const Forms: BreezeAPI['forms'];
export const A11y: BreezeAPI['a11y'];
export const Directives: any;
export const codeframe: BreezeAPI['codeframe'];
export const suspense: BreezeAPI['suspense'];
export const portal: BreezeAPI['portal'];
export const errorBoundary: BreezeAPI['errorBoundary'];
export const calculateVirtualWindow: BreezeAPI['calculateVirtualWindow'];
export const Profiler: Profiler;
export default Breeze;

declare global {
  interface Window {
    __BREEZE_DEVTOOLS__?: {
      version: string;
      getGraph(): { nodes: Array<{ id: string; type: string; value: any; label: string }>; edges: Array<{ from: string; to: string }>; hasCycle: boolean; cycles: string[][] };
      getTable(): any[];
      getReport(): any;
      detectCycles(): { hasCycle: boolean; cycles: string[][] };
      onUpdate(fn: (data: any) => void): () => void;
    };
  }
}
