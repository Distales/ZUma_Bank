import { reactive } from 'vue';

// The same preference store serves the Vue app, HTML exercises and server-rendered pages.
const store = window.ZUmaPreferences;
export const preferences = reactive({ ...store.getSnapshot() });
export const setTheme = store.setTheme;
export const setLocale = store.setLocale;

function updatePreferences(event) {
  Object.assign(preferences, event.detail);
}

document.addEventListener('zuma:preferences', updatePreferences);
if (import.meta.hot) {
  import.meta.hot.dispose(() => document.removeEventListener('zuma:preferences', updatePreferences));
}

export const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
