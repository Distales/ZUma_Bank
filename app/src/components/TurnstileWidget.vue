<template>
  <div class="turnstile-field">
    <div v-if="siteKey" ref="mountPoint" class="turnstile-field__mount" />
    <p v-else class="turnstile-field__missing">{{ t('auth.turnstileMissing') }}</p>
    <p v-if="loadError" class="field-error" role="alert">{{ t('errors.TURNSTILE_UNAVAILABLE') }}</p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { preferences } from '../state/preferences.js';
import { useI18n } from '../i18n/index.js';

const props = defineProps({ modelValue: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();
const mountPoint = ref(null);
const loadError = ref(false);
const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
let widgetId = null;
let disposed = false;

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
    script.onerror = reject;
    document.head.append(script);
  });
}

async function renderWidget() {
  if (!siteKey || !mountPoint.value) return;
  try {
    await loadTurnstile();
    if (disposed || !mountPoint.value || !window.turnstile) return;
    widgetId = window.turnstile.render(mountPoint.value, {
      sitekey: siteKey,
      theme: preferences.theme,
      callback: (token) => emit('update:modelValue', token),
      'expired-callback': () => emit('update:modelValue', ''),
      'error-callback': () => {
        emit('update:modelValue', '');
        loadError.value = true;
      },
    });
  } catch {
    loadError.value = true;
  }
}

onMounted(renderWidget);
watch(() => props.modelValue, (value) => {
  if (!value) loadError.value = false;
});
onBeforeUnmount(() => {
  disposed = true;
  if (widgetId !== null && window.turnstile) window.turnstile.remove(widgetId);
});
</script>
