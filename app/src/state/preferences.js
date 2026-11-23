import { reactive, watch } from 'vue';

function readTheme() {
  const saved = localStorage.getItem('zuma.theme');
  if (saved === 'light' || saved === 'dark') return saved;
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const preferences = reactive({
  theme: readTheme(),
  locale: localStorage.getItem('zuma.locale') || 'ru',
});

export function setTheme(theme) {
  preferences.theme = theme === 'dark' ? 'dark' : 'light';
}

export function setLocale(locale) {
  if (['ru', 'kk', 'en'].includes(locale)) preferences.locale = locale;
}

watch(() => preferences.theme, (theme) => {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('zuma.theme', theme);
}, { immediate: true });

watch(() => preferences.locale, (locale) => {
  document.documentElement.lang = locale;
  localStorage.setItem('zuma.locale', locale);
}, { immediate: true });

export const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
