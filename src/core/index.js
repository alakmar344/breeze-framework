import { BreezeAPI, devtoolsHook } from './api.js';
import {
  signal,
  computed,
  effect,
  batch,
  enableAutoBatch,
  disableAutoBatch,
  flushSync,
  detectGraphCycles
} from './reactive.js';
import { createStore, State } from './state.js';
import { Parser } from './parser.js';
import { Renderer } from './renderer.js';
import { Router } from './router.js';
import { renderToString } from './ssr.js';
import { hydrate } from './hydration.js';
import { defineElement } from './webcomponents.js';
import { Adapters as adapt } from './adapters.js';
import {
  sanitizeUrl,
  sanitizeHtml,
  setSafeHTML,
  reportError,
  BreezeConfig
} from './config.js';
import {
  Context,
  Refs,
  Scheduler,
  I18n,
  Forms,
  A11y,
  Directives,
  codeframe,
  suspense,
  portal,
  errorBoundary
} from './dx.js';
import { calculateVirtualWindow } from './virtual-list.js';
import { Profiler } from './profiler.js';

export {
  BreezeAPI,
  BreezeAPI as Breeze,
  devtoolsHook,
  signal,
  computed,
  effect,
  batch,
  enableAutoBatch,
  disableAutoBatch,
  flushSync,
  detectGraphCycles,
  createStore,
  State,
  Parser,
  Renderer,
  Router,
  renderToString,
  hydrate,
  defineElement,
  adapt,
  sanitizeUrl,
  sanitizeHtml,
  setSafeHTML,
  reportError,
  BreezeConfig,
  Context,
  Refs,
  Scheduler,
  I18n,
  Forms,
  A11y,
  Directives,
  codeframe,
  suspense,
  portal,
  errorBoundary,
  calculateVirtualWindow,
  Profiler
};

export default BreezeAPI;
