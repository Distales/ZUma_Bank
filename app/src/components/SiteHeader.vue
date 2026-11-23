<template>
  <header class="site-header">
    <RouterLink class="brand" to="/" aria-label="ZUma Bank — главная">
      <span class="brand__mark">ZU</span><span class="brand__name">ma Bank</span>
    </RouterLink>
    <nav class="site-header__nav" :aria-label="t('common.mainNavigation')">
      <RouterLink to="/" class="site-header__link">{{ t('nav.home') }}</RouterLink>
      <RouterLink to="/login" class="site-header__link">{{ t('auth.login') }}</RouterLink>
    </nav>
    <NotificationsPanel v-if="session.user?.role === 'client'" />
    <HeaderControls />
  </header>
</template>

<script setup>
import HeaderControls from './HeaderControls.vue';
import NotificationsPanel from './NotificationsPanel.vue';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';

const { t } = useI18n();
</script>
