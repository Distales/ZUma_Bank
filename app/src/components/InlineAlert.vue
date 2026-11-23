<template>
  <div v-if="message" class="inline-alert" :class="`inline-alert--${tone}`" :role="tone === 'error' ? 'alert' : 'status'">
    <span class="inline-alert__icon" aria-hidden="true">{{ tone === 'error' ? '!' : '✓' }}</span>
    <span>{{ message }}</span>
    <button v-if="dismissible" class="inline-alert__close" type="button" :aria-label="t('common.close')" @click="$emit('dismiss')">×</button>
  </div>
</template>

<script setup>
import { useI18n } from '../i18n/index.js';

defineProps({ message: { type: String, default: '' }, tone: { type: String, default: 'error' }, dismissible: { type: Boolean, default: false } });
defineEmits(['dismiss']);
const { t } = useI18n();
</script>
