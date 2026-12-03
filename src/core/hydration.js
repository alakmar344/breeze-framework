import { BreezeConfig } from './config.js';
import { Parser } from './parser.js';
import { State } from './state.js';
import { Renderer } from './renderer.js';
import { Router } from './router.js';
import { Lifecycle, EventBus } from './registries.js';

// ═══════════════════════════════════════════════════════════════════════
// HYDRATION — Non-destructive SSR DOM Attachment & Self-Healing
// ═══════════════════════════════════════════════════════════════════════

export function hydrate(sourceOrAst, rootSelector) {
  rootSelector = rootSelector || '#app';
  const root = typeof rootSelector === 'string'
    ? document.querySelector(rootSelector)
    : rootSelector;
  if (!root) return;

  const ast = typeof sourceOrAst === 'string' ? Parser.parse(sourceOrAst) : sourceOrAst;
  Router.init();
  const hasSSR = root && root.children && root.children.length > 0;
  if (hasSSR) {
    try {
      attachHydration(ast, root);
    } catch (_) {
      Renderer.render(ast, root);
    }
  } else {
    Renderer.render(ast, root);
  }
  Lifecycle.triggerMount(root);
  EventBus.emit('breeze:hydrated', { root, ast, reused: hasSSR });
}

function attachHydration(ast, root) {
  root._bzStore = State;
  root._bzCleanups = [];

  const walk = (nodes, parentEl) => {
    if (!nodes || !parentEl) return;
    let childIdx = 0;
    for (let ni = 0; ni < nodes.length; ni++) {
      const node = nodes[ni];
      if (!node) continue;
      if (['theme', 'seo', 'schema', 'aeo', 'geo', 'app', 'state', 'style', 'def', 'portal'].includes(node.type)) {
        Renderer.renderNode(node, null, State);
        continue;
      }
      if (node.type === 'if' || node.type === 'elif' || node.type === 'else') {
        const keys = [];
        if (node.conditionKey) keys.push(String(node.conditionKey).split('.')[0]);
        for (let k = ni + 1; k < nodes.length; k++) {
          const s = nodes[k];
          if (s.type === 'elif' && s.conditionKey) keys.push(String(s.conditionKey).split('.')[0]);
          else if (s.type === 'else') continue;
          else break;
        }
        keys.forEach(k => {
          const unwatch = State.watch(k, () => {
            if (!root._bzHydratedUpgraded) {
              root._bzHydratedUpgraded = true;
              Renderer.render(ast, root);
            }
          });
          root._bzCleanups.push(unwatch);
        });
        while (ni + 1 < nodes.length && (nodes[ni + 1].type === 'elif' || nodes[ni + 1].type === 'else')) ni++;
        childIdx++;
        continue;
      }
      if (node.type === 'each' || node.type === 'virtual-each') {
        const baseKey = String(node.listKey).split('.')[0];
        const unwatch = State.watch(baseKey, () => {
          if (!root._bzHydratedUpgraded) {
            root._bzHydratedUpgraded = true;
            Renderer.render(ast, root);
          }
        });
        root._bzCleanups.push(unwatch);
        childIdx++;
        continue;
      }

      let domChild = parentEl.children ? parentEl.children[childIdx] : null;
      if (domChild) {
        const expectedTag = (node.tag || node.type || 'div').toLowerCase();
        const actualTag = (domChild.tagName || '').toLowerCase();
        if (expectedTag !== 'component' && actualTag && expectedTag !== actualTag) {
          if (BreezeConfig.warn && typeof console !== 'undefined' && console.warn) {
            console.warn(`[Breeze Hydration] Mismatch at <${actualTag}> (expected <${expectedTag}>). Attempting recovery...`);
          }
          let found = null;
          for (let s = childIdx + 1; s < parentEl.children.length; s++) {
            if ((parentEl.children[s].tagName || '').toLowerCase() === expectedTag) {
              found = parentEl.children[s];
              childIdx = s;
              break;
            }
          }
          domChild = found || domChild;
        }
        domChild._bzStore = State;
        try {
          if (node.text && /\{([\w.$-]+)\}/.test(node.text)) {
            domChild.textContent = '';
            Renderer.setTextWithBindings(domChild, node.text, State);
          }
          if (node.modifiers) Renderer.applyModifiers(domChild, node.modifiers);
        } catch (_) {}
        if (node.children && node.children.length && domChild.children) {
          walk(node.children, domChild);
        }
      }
      childIdx++;
      if (childIdx > 5000) break;
    }
  };

  ast.filter(n => n && n.type === 'state').forEach(n => State.set(n.key, n.value));
  walk(ast, root);
}
