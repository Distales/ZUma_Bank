<template>
  <div class="app-layout">
    <SiteHeader />
    <div class="app-layout__body">
      <aside class="side-nav" :aria-label="t('common.accountNavigation')">
        <div class="side-nav__identity">
          <span class="avatar">{{ initials }}</span>
          <span class="side-nav__identity-text"><strong>{{ fullName }}</strong><small>{{ t(`status.${session.user?.role || 'client'}`) }}</small></span>
        </div>
        <nav class="side-nav__links">
          <RouterLink v-for="link in visibleLinks" :key="link.to" :to="link.to" class="side-nav__link">
            <span class="side-nav__icon" aria-hidden="true">{{ link.icon }}</span>
            <span>{{ t(link.label) }}</span>
          </RouterLink>
        </nav>
        <div class="side-nav__foot">
          <p class="school-mark"><span class="school-mark__leaf">◒</span>{{ t('brand.school') }}</p>
          <button class="text-button" type="button" :disabled="loggingOut" @click="logout">{{ loggingOut ? t('common.loading') : `↗ ${t('nav.logout')}` }}</button>
        </div>
      </aside>
      <main class="app-layout__main" id="main-content">
        <component :is="page" />
      </main>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import SiteHeader from './SiteHeader.vue';
import { session } from '../state/session.js';
import { apiRequest } from '../api.js';
import { useI18n } from '../i18n/index.js';

defineProps({ page: { type: Object, required: true } });
const { t } = useI18n();
const router = useRouter();
const loggingOut = ref(false);
const fullName = computed(() => [session.user?.firstName, session.user?.lastName].filter(Boolean).join(' ') || session.user?.username || 'ZUma');
const initials = computed(() => fullName.value.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase());
const visibleLinks = computed(() => {
  const links = [
    { to: '/dashboard', label: 'nav.dashboard', icon: '⌂' },
    { to: '/transfer', label: 'nav.transfer', icon: '↗' },
    { to: '/activity', label: 'nav.activity', icon: '◷' },
    { to: '/recipients', label: 'nav.recipients', icon: '♡' },
  ];
  if (['admin', 'superadmin'].includes(session.user?.role)) {
    links.push({ to: '/admin/requests', label: 'nav.requests', icon: '◉' });
    links.push({ to: '/admin/audit', label: 'nav.audit', icon: '≋' });
  }
  if (session.user?.role === 'superadmin') links.push({ to: '/technical', label: 'nav.technical', icon: '⚙' });
  return links;
});

async function logout() {
  loggingOut.value = true;
  try {
    await apiRequest('/auth/logout', { method: 'POST' });
  } catch {
    // Clear client state even if the service has already dropped the session.
  } finally {
    session.clear();
    loggingOut.value = false;
    await router.push({ name: 'login' });
  }
}
</script>
