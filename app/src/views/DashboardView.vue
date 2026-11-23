<template>
  <section class="page-content">
    <header class="page-heading page-heading--split">
      <div><p class="eyebrow">{{ t('dashboard.greeting', { name: firstName }) }}</p><h1>{{ t('dashboard.title') }}</h1><p>{{ t('dashboard.subtitle') }}</p></div>
      <button class="button button--primary" type="button" :disabled="opening" @click="openAccount">{{ opening ? t('common.loading') : t('dashboard.openAccount') }} <span aria-hidden="true">+</span></button>
    </header>

    <InlineAlert :message="errorMessage" />
    <InlineAlert v-if="notice" :message="notice" tone="success" />

    <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
    <template v-else-if="accounts.length">
      <article class="balance-card">
        <div><small>{{ t('dashboard.total') }}</small><strong>{{ formatKzt(totalBalance, locale) }}</strong></div>
        <div class="balance-card__badge"><span class="status-dot" /> {{ t('dashboard.accounts') }} · {{ accounts.length }}</div>
        <span class="balance-card__watermark" aria-hidden="true">Z</span>
      </article>
      <section class="section-block" aria-labelledby="accounts-title">
        <div class="section-heading"><div><p class="eyebrow">KZT · ₸</p><h2 id="accounts-title">{{ t('dashboard.accounts') }}</h2></div><RouterLink class="text-link" to="/activity">{{ t('dashboard.viewHistory') }} →</RouterLink></div>
        <div class="account-grid">
          <article v-for="account in accounts" :key="account.id" class="account-card" :class="{ 'account-card--primary': account.isPrimary }">
            <div class="account-card__top"><span class="account-chip">Z</span><span v-if="account.isPrimary" class="pill pill--primary">{{ t('dashboard.primary') }}</span><span v-else class="pill" :class="account.status === 'blocked' ? 'pill--danger' : 'pill--quiet'">{{ t(`dashboard.${account.status}`) }}</span></div>
            <small>{{ t('dashboard.accountNumber') }}</small>
            <p class="account-card__number">{{ account.accountNumber }}</p>
            <strong class="account-card__balance">{{ formatKzt(account.balanceMinor, locale) }}</strong>
            <button v-if="!account.isPrimary && account.status !== 'blocked'" class="button button--quiet button--small" type="button" :disabled="primaryBusy === account.id" @click="setPrimary(account)">{{ primaryBusy === account.id ? t('common.loading') : t('dashboard.makePrimary') }}</button>
          </article>
          <button class="account-card account-card--new" type="button" :disabled="opening" @click="openAccount"><span>+</span><strong>{{ t('dashboard.openAccount') }}</strong></button>
        </div>
        <p class="section-note">{{ t('dashboard.firstAccountHint') }}</p>
      </section>
      <section class="quick-actions"><RouterLink class="quick-action" to="/transfer"><span>↗</span><strong>{{ t('dashboard.quickTransfer') }}</strong><i>→</i></RouterLink><RouterLink class="quick-action" to="/activity"><span>◷</span><strong>{{ t('dashboard.viewHistory') }}</strong><i>→</i></RouterLink></section>
    </template>
    <section v-else class="empty-state">
      <span class="empty-state__symbol" aria-hidden="true">◒</span>
      <h2>{{ t('dashboard.emptyTitle') }}</h2><p>{{ t('dashboard.emptyText') }}</p>
      <button class="button button--primary" type="button" :disabled="opening" @click="openAccount">{{ t('dashboard.openAccount') }} <span aria-hidden="true">+</span></button>
      <small>{{ t('dashboard.firstAccountHint') }}</small>
    </section>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { apiRequest, collectionItems, apiErrorCode } from '../api.js';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt } from '../utils/format.js';
import InlineAlert from '../components/InlineAlert.vue';

const { t, locale } = useI18n();
const accounts = ref([]);
const loading = ref(true);
const opening = ref(false);
const primaryBusy = ref('');
const errorCode = ref('');
const notice = ref('');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const firstName = computed(() => session.user?.firstName || session.user?.username || '');
const totalBalance = computed(() => accounts.value.reduce((total, account) => total + Number(account.balanceMinor || 0), 0));

onMounted(loadAccounts);

async function loadAccounts() {
  loading.value = true;
  errorCode.value = '';
  try {
    accounts.value = collectionItems(await apiRequest('/accounts'));
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    loading.value = false;
  }
}

async function openAccount() {
  opening.value = true;
  errorCode.value = '';
  notice.value = '';
  try {
    await apiRequest('/accounts', { method: 'POST', idempotent: true });
    notice.value = t('dashboard.openSuccess');
    await loadAccounts();
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    opening.value = false;
  }
}

async function setPrimary(account) {
  primaryBusy.value = account.id;
  errorCode.value = '';
  try {
    await apiRequest(`/accounts/${encodeURIComponent(account.id)}/primary`, { method: 'PUT' });
    accounts.value = accounts.value.map((item) => ({ ...item, isPrimary: item.id === account.id }));
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    primaryBusy.value = '';
  }
}
</script>
