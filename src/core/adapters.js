import { camelCase, kebabCase } from 'scule';
import { safeDestr } from 'destr';
import { defineElement } from './webcomponents.js';
import { isUnsafeKeySegment } from './config.js';

// ═══════════════════════════════════════════════════════════════════════
// ADAPTERS — React 18/19 (createRoot + legacy fallback), Vue 3/2, and
// Framework-Agnostic Custom Element Interop (Angular / Svelte / Web)
// ═══════════════════════════════════════════════════════════════════════

const ADAPTER_REGISTRY = new Map();

function parseAttributeValue(val) {
  if (val === null) return undefined;
  if (val === '') return true;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null') return null;
  if (val === 'undefined') return undefined;
  try {
    return safeDestr(val);
  } catch (_) {
    return val;
  }
}

function propNamesFromOptions(options) {
  const props = (options && options.props) || [];
  if (Array.isArray(props)) return props.filter(p => !isUnsafeKeySegment(p));
  return Object.keys(props).filter(p => !isUnsafeKeySegment(p));
}

function buildPropsFromAttributes(el, propList, options) {
  const props = {};
  const declared = (options && options.props) || {};
  for (const name of propList) {
    const attrName = kebabCase(name);
    if (el.hasAttribute(attrName)) {
      props[name] = parseAttributeValue(el.getAttribute(attrName));
    } else if (Object.prototype.hasOwnProperty.call(declared, name) && declared[name] !== undefined) {
      props[name] = declared[name];
    }
  }
  return props;
}

function getEnv(name) {
  if (typeof window !== 'undefined' && window[name] !== undefined) return window[name];
  if (typeof globalThis !== 'undefined' && globalThis[name] !== undefined) return globalThis[name];
  return undefined;
}

function getReactCreateRoot() {
  const RDC = getEnv('ReactDOMClient');
  if (RDC && typeof RDC.createRoot === 'function') {
    return RDC.createRoot;
  }
  const RD = getEnv('ReactDOM');
  if (RD && typeof RD.createRoot === 'function') {
    return RD.createRoot;
  }
  return null;
}

function renderReactInto(React, host, Component, props, existingRoot) {
  const createRoot = getReactCreateRoot();
  const element = React.createElement(Component, props || {});
  if (createRoot) {
    const root = existingRoot || createRoot(host);
    root.render(element);
    return { root, isModern: true };
  }
  const RD = getEnv('ReactDOM');
  if (RD && typeof RD.render === 'function') {
    RD.render(element, host);
    return { root: null, isModern: false };
  }
  throw new Error('[Breeze React Adapter] Neither ReactDOM.createRoot (React 18/19) nor ReactDOM.render was found.');
}

export function registerReactAdapter(tagName, ReactComponent, options) {
  const React = getEnv('React');
  const hasReactDOM = Boolean(getEnv('ReactDOM') || getEnv('ReactDOMClient'));
  if (!React || !hasReactDOM) {
    throw new Error(
      '[Breeze React Adapter] React and ReactDOM (or ReactDOMClient) must be available on window. ' +
      'Load them before calling Breeze.adapt.react().'
    );
  }
  const propList = propNamesFromOptions(options);
  const observedAttributes = propList.map(n => kebabCase(n));

  ADAPTER_REGISTRY.set(tagName, { framework: 'react', component: ReactComponent, options });

  defineElement(tagName, [], {
    observedAttributes,
    shadow: !!(options && options.shadow),
    initialState: {},
    connected() {
      const host = (options && options.shadow) ? (this.shadowRoot || this.attachShadow({ mode: 'open' })) : this;
      const props = buildPropsFromAttributes(this, propList, options);
      this._bzReactHost = host;
      this._bzReactProps = props;
      const state = renderReactInto(React, host, ReactComponent, props, this._bzReactRootObj);
      this._bzReactRootObj = state.root;
      this._bzReactModern = state.isModern;
      this._bzReactRender = () => {
        const nextState = renderReactInto(React, this._bzReactHost, ReactComponent, { ...this._bzReactProps }, this._bzReactRootObj);
        this._bzReactRootObj = nextState.root;
      };
    },
    attributeChanged(name, oldValue, newValue) {
      if (!this._bzReactProps) return;
      const propName = camelCase(name);
      if (!propList.includes(propName) || isUnsafeKeySegment(propName)) return;
      this._bzReactProps[propName] = parseAttributeValue(newValue);
      if (this._bzReactRender) this._bzReactRender();
    },
    disconnected() {
      const RD = getEnv('ReactDOM');
      if (this._bzReactRootObj && typeof this._bzReactRootObj.unmount === 'function') {
        this._bzReactRootObj.unmount();
      } else if (this._bzReactHost && RD && RD.unmountComponentAtNode) {
        RD.unmountComponentAtNode(this._bzReactHost);
      }
      this._bzReactRootObj = null;
      this._bzReactHost = null;
      this._bzReactRender = null;
      this._bzReactProps = null;
    }
  });

  return tagName;
}

export function registerVueAdapter(tagName, VueComponent, options) {
  const Vue = getEnv('Vue');
  if (!Vue) {
    throw new Error(
      '[Breeze Vue Adapter] Vue must be available on window. ' +
      'Load it before calling Breeze.adapt.vue().'
    );
  }
  const propList = propNamesFromOptions(options);
  const observedAttributes = propList.map(n => kebabCase(n));

  ADAPTER_REGISTRY.set(tagName, { framework: 'vue', component: VueComponent, options });

  defineElement(tagName, [], {
    observedAttributes,
    shadow: !!(options && options.shadow),
    initialState: {},
    connected() {
      const host = (options && options.shadow) ? (this.shadowRoot || this.attachShadow({ mode: 'open' })) : this;
      const props = buildPropsFromAttributes(this, propList, options);
      this._bzVueHost = host;
      this._bzVueProps = Vue.reactive ? Vue.reactive(props) : props;
      const app = Vue.createApp
        ? Vue.createApp(VueComponent, this._bzVueProps)
        : new Vue({ render: h => h(VueComponent, { props: this._bzVueProps }) });
      this._bzVueApp = app;
      if (app.mount) app.mount(host);
      else app.$mount(host);
    },
    attributeChanged(name, oldValue, newValue) {
      if (!this._bzVueProps) return;
      const propName = camelCase(name);
      if (!propList.includes(propName) || isUnsafeKeySegment(propName)) return;
      const next = parseAttributeValue(newValue);
      this._bzVueProps[propName] = next;
    },
    disconnected() {
      if (this._bzVueApp) {
        if (this._bzVueApp.unmount) this._bzVueApp.unmount();
        else if (this._bzVueApp.$destroy) this._bzVueApp.$destroy();
      }
      this._bzVueApp = null;
      this._bzVueHost = null;
      this._bzVueProps = null;
    }
  });

  return tagName;
}

export function mountReact(ReactComponent, host, props) {
  const React = getEnv('React');
  const hasReactDOM = Boolean(getEnv('ReactDOM') || getEnv('ReactDOMClient'));
  if (!React || !hasReactDOM) {
    throw new Error('[Breeze React Adapter] React and ReactDOM (or ReactDOMClient) are required.');
  }
  const state = renderReactInto(React, host, ReactComponent, props || {}, null);
  return {
    update(nextProps) {
      renderReactInto(React, host, ReactComponent, nextProps || props || {}, state.root);
    },
    unmount() {
      const RD = getEnv('ReactDOM');
      if (state.root && typeof state.root.unmount === 'function') {
        state.root.unmount();
      } else if (RD && RD.unmountComponentAtNode) {
        RD.unmountComponentAtNode(host);
      }
    }
  };
}

export function mountVue(VueComponent, host, props) {
  const Vue = getEnv('Vue');
  if (!Vue) {
    throw new Error('[Breeze Vue Adapter] Vue is required.');
  }
  const reactiveProps = Vue.reactive ? Vue.reactive(Object.assign({}, props || {})) : Object.assign({}, props || {});
  const app = Vue.createApp
    ? Vue.createApp(VueComponent, reactiveProps)
    : new Vue({ render: h => h(VueComponent, { props: reactiveProps }) });
  if (app.mount) app.mount(host);
  else app.$mount(host);
  return {
    update(nextProps) {
      Object.assign(reactiveProps, nextProps || {});
    },
    unmount() {
      if (app.unmount) app.unmount();
      else if (app.$destroy) app.$destroy();
    }
  };
}

// Exposes a Breeze template as a framework-neutral Web Component ready for
// Angular (CUSTOM_ELEMENTS_SCHEMA), React 19 custom elements, Vue 3, or HTML.
export function registerCustomElementAdapter(tagName, template, options = {}) {
  ADAPTER_REGISTRY.set(tagName, { framework: 'web-component', component: template, options });
  return defineElement(tagName, template, options);
}

export const Adapters = {
  react: registerReactAdapter,
  vue: registerVueAdapter,
  customElement: registerCustomElementAdapter,
  mountReact,
  mountVue,
  list() {
    return Array.from(ADAPTER_REGISTRY.entries()).map(([tag, meta]) => ({ tag, framework: meta.framework }));
  }
};
