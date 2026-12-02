<template>
  <div class="turnstile-field">
    <div v-if="siteKey" ref="mountPoint" class="turnstile-field__mount" />
    <p v-else class="turnstile-field__missing">{{ t('auth.turnstileMissing') }}</p>
    <div v-if="loadError">
      <p class="field-error" role="alert">{{ t('errors.TURNSTILE_UNAVAILABLE') }}</p>
      <button class="text-link" type="button" @click="renderWidget">{{ t('common.retry') }}</button>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { preferences } from '../state/preferences.js';
import { useI18n } from '../i18n/index.js';

defineProps({ modelValue: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();
const mountPoint = ref(null);
const loadError = ref(false);
const siteKey = document.querySelector('meta[name="zuma-turnstile-site-key"]')?.content || import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
let widgetId = null;
let version = 0;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  const existing = document.querySelector('script[data-zuma-turnstile]');
  if (existing) {
    return new Promise((resolve, reject) => {
      if (window.turnstile) resolve();
      else {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
      }
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.zumaTurnstile = 'true';
    script.onload = resolve;
    script.onerror = (error) => {
      script.remove();
      reject(error);
    };
    document.head.append(script);
  });
}

async function renderWidget() {
  if (!siteKey || !mountPoint.value) return;
  const rendering = ++version;
  if (widgetId !== null) window.turnstile?.remove(widgetId);
  widgetId = null;
  emit('update:modelValue', '');
  loadError.value = false;
  try {
    await loadTurnstile();
    if (version !== rendering || !mountPoint.value) return;
    widgetId = window.turnstile.render(mountPoint.value, {
      sitekey: siteKey,
      theme: preferences.theme,
      callback: (token) => {
        if (version !== rendering) return;
        loadError.value = false;
        emit('update:modelValue', token);
      },
      'expired-callback': () => {
        if (version === rendering) emit('update:modelValue', '');
      },
      'error-callback': () => {
        if (version !== rendering) return;
        emit('update:modelValue', '');
        loadError.value = true;
      },
    });
  } catch {
    if (rendering === version) loadError.value = true;
  }
}

onMounted(renderWidget);
watch(() => preferences.theme, renderWidget);
onBeforeUnmount(() => {
  version += 1;
  if (widgetId !== null && window.turnstile) window.turnstile.remove(widgetId);
});
</script>
