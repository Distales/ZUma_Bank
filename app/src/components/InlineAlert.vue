<template>
  <div v-if="message" class="inline-alert" :class="'inline-alert--' + tone" :role="tone === 'error' ? 'alert' : 'status'">
    <component :is="tone === 'error' ? PhInfo : PhCheckCircle" :size="20" aria-hidden="true" />
    <span>{{ message }}</span>
    <button v-if="dismissible" class="inline-alert__close" type="button" :aria-label="t('common.close')" @click="$emit('dismiss')"><PhX :size="17" aria-hidden="true" /></button>
  </div>
</template>

<script setup>
import { PhCheckCircle, PhInfo, PhX } from '@phosphor-icons/vue';
import { useI18n } from '../i18n/index.js';
defineProps({ message: { type: String, default: '' }, tone: { type: String, default: 'error' }, dismissible: { type: Boolean, default: false } });
defineEmits(['dismiss']);
const { t } = useI18n();
</script>

<style scoped>
.inline-alert { display: flex; align-items: flex-start; gap: .7rem; color: var(--ink); padding: .85rem 1rem; border: 1px solid color-mix(in srgb, #a26949 40%, var(--line)); border-radius: .65rem; background: color-mix(in srgb, var(--canvas) 95%, #a26949); font-size: .875rem; line-height: 1.5; }
.inline-alert > svg { flex: 0 0 auto; color: #a76d4a; margin-top: .02rem; }
.inline-alert--success { border-color: var(--line); background: color-mix(in srgb, var(--canvas) 90%, var(--accent)); }
.inline-alert--success > svg { color: var(--accent); }
.inline-alert__close { display: grid; place-items: center; flex: 0 0 2rem; height: 2rem; margin: -.3rem -.3rem -.3rem auto; border: 0; background: none; color: inherit; cursor: pointer; }
</style>
