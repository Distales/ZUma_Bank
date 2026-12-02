<template>
  <section class="cabinet-fetch" role="status">
    <PhCloudSlash :size="32" aria-hidden="true" />
    <h2>{{ t('errors.' + code) }}</h2>
    <button v-if="code !== 'FEATURE_UNAVAILABLE'" type="button" class="button button--quiet" @click="$emit('retry')">
      <PhArrowClockwise :size="17" aria-hidden="true" />{{ t('common.retry') }}
    </button>
  </section>
</template>

<script setup>
import { PhArrowClockwise, PhCloudSlash } from '@phosphor-icons/vue';
import { useI18n } from '../i18n/index.js';

defineProps({ code: { type: String, required: true } });
defineEmits(['retry']);
const { t } = useI18n();
</script>
