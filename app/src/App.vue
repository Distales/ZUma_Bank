<template>
  <div class="site-root">
    <DuneBackdrop />
    <a class="skip-link" href="#main-content">{{ t('common.skipToContent') }}</a>
    <RouterView v-slot="{ Component, route }">
      <AppLayout v-if="route.meta.shell" :page="Component" />
      <component :is="Component" v-else />
    </RouterView>
    <SiteFooter />
  </div>
</template>

<script setup>
import AppLayout from './components/AppLayout.vue';
import DuneBackdrop from './components/DuneBackdrop.vue';
import SiteFooter from './components/SiteFooter.vue';
import { useI18n } from './i18n/index.js';

const { t } = useI18n();
</script>
