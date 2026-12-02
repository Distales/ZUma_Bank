<template>
  <header class="site-header">
    <RouterLink class="wordmark" to="/" :aria-label="`ZUma Bank · ${t('nav.home')}`">
      <span class="wordmark__zu">ZU</span><span class="wordmark__ma">ma</span><span class="wordmark__bank">Bank</span>
    </RouterLink>
    <div class="site-header__actions">
      <NotificationsPanel v-if="session.user?.role === 'client' && route.meta.shell" />
      <HeaderControls />
    </div>
  </header>
</template>

<script setup>
import { useRoute } from 'vue-router';
import HeaderControls from './HeaderControls.vue';
import NotificationsPanel from './NotificationsPanel.vue';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';

const route = useRoute();
const { t } = useI18n();
</script>

<style scoped>
.site-header {
  position: relative; z-index: 8; display: flex; align-items: center; justify-content: space-between;
  min-height: var(--header-height); padding: 10px var(--edge); gap: 12px;
}
.wordmark { display: inline-flex; align-items: baseline; flex-shrink: 0; color: var(--ink); font-size: clamp(24px, 2.1vw, 33px); line-height: 1; letter-spacing: -.065em; text-decoration: none; }
.wordmark__zu, .wordmark__ma { font-weight: 780; }
.wordmark__ma { color: var(--accent); }
.wordmark__bank { font-weight: 390; margin-left: .19em; }
.site-header__actions { display: flex; align-items: center; gap: clamp(8px, 2vw, 32px); }
</style>
