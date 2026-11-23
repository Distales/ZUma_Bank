import { computed } from 'vue';
import { preferences, setLocale } from '../state/preferences.js';
import ru from './ru.json';
import kk from './kk.json';
import en from './en.json';

const dictionaries = { ru, kk, en };

export function t(key, params = {}) {
  const parts = key.split('.');
  let value = dictionaries[preferences.locale] || ru;
  for (const part of parts) value = value?.[part];
  if (typeof value !== 'string') {
    value = parts.reduce((node, part) => node?.[part], ru) || params.fallback || key;
  }
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`));
}

export function useI18n() {
  return {
    locale: computed(() => preferences.locale),
    setLocale,
    t,
  };
}

export function installI18n(app) {
  app.config.globalProperties.$t = t;
  app.config.globalProperties.$locale = computed(() => preferences.locale);
}
