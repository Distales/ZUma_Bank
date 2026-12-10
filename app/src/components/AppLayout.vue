<template>
  <div class="app-layout">
    <SiteHeader />
    <div class="cabinet">
      <aside class="cabinet-nav">
        <RouterLink to="/profile" class="cabinet-profile" :aria-label="t('profile.title')">
          <span class="cabinet-profile__avatar" aria-hidden="true">
            <img v-if="avatarVisible" :src="avatarUrl" alt="" @error="avatarVisible = false" />
            <span v-else>{{ initials }}</span>
          </span>
          <span class="cabinet-profile__name"><strong>{{ fullName }}</strong><small>{{ t('status.' + session.user?.role) }}</small></span>
        </RouterLink>
        <nav class="cabinet-links" :aria-label="t('common.accountNavigation')">
          <RouterLink v-for="link in visibleLinks" :key="link.to" :to="link.to" class="cabinet-link">
            <component :is="link.icon" :size="21" aria-hidden="true" />
            <span>{{ t(link.label) }}</span>
          </RouterLink>
        </nav>
        <button class="cabinet-logout" type="button" :aria-label="t('nav.logout')" :title="t('nav.logout')" :disabled="loggingOut" @click="logout">
          <PhSignOut :size="20" aria-hidden="true" /><span>{{ t(loggingOut ? 'common.loading' : 'nav.logout') }}</span>
        </button>
      </aside>
      <main id="main-content" tabindex="-1" class="cabinet-main">
        <InlineAlert :message="logoutError ? t('errors.' + logoutError) : ''" />
        <component :is="page" />
      </main>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { PhAddressBook, PhArrowsLeftRight, PhBank, PhClockCounterClockwise, PhTarget, PhListChecks, PhNotebook, PhSignOut, PhSquaresFour, PhWrench } from '@phosphor-icons/vue';
import SiteHeader from './SiteHeader.vue';
import InlineAlert from './InlineAlert.vue';
import { session } from '../state/session.js';
import { apiErrorCode, apiRequest } from '../api.js';
import { useI18n } from '../i18n/index.js';
import '../styles/cabinet.css';

defineProps({ page: { type: Object, required: true } });
const { t } = useI18n();
const router = useRouter();
const loggingOut = ref(false);
const avatarVisible = ref(true);
const avatarUrl = computed(() => '/api/v1/me/avatar?v=' + session.avatarRevision);
watch(avatarUrl, () => { avatarVisible.value = true; });
const logoutError = ref('');
const fullName = computed(() => [session.user?.firstName, session.user?.lastName].filter(Boolean).join(' ') || session.user?.username || '');
const initials = computed(() => fullName.value.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase());

const clientLinks = [
  { to: '/dashboard', label: 'nav.dashboard', icon: PhSquaresFour },
  { to: '/transfer', label: 'nav.transfer', icon: PhArrowsLeftRight },
  { to: '/activity', label: 'nav.activity', icon: PhClockCounterClockwise },
  { to: '/recipients', label: 'nav.recipients', icon: PhAddressBook },
  { to: '/goals', label: 'goals.title', icon: PhTarget },
  { to: '/products', label: 'nav.products', icon: PhBank },
];
const staffLinks = [
  { to: '/admin/requests', label: 'nav.requests', icon: PhListChecks },
  { to: '/admin/audit', label: 'nav.audit', icon: PhNotebook },
];
const visibleLinks = computed(() => {
  if (session.user?.role === 'superadmin') return [...staffLinks, { to: '/technical', label: 'nav.technical', icon: PhWrench }];
  return session.user?.role === 'admin' ? staffLinks : clientLinks;
});

async function logout() {
  loggingOut.value = true;
  logoutError.value = '';
  try {
    await apiRequest('/auth/logout', { method: 'POST' });
  } catch (error) {
    if (error.status !== 401) {
      logoutError.value = apiErrorCode(error);
      return;
    }
  } finally {
    loggingOut.value = false;
  }
  session.clear();
  await router.push({ name: 'login' });
}
</script>
