<template>
  <section class="page-content dashboard">
    <header class="page-heading page-heading--split">
      <div>
        <p class="cabinet-greeting">{{ t('dashboard.greeting', { name: firstName }) }}</p>
        <h1>{{ t('dashboard.title') }}</h1>
      </div>
      <button v-if="accounts.length" class="button button--primary" type="button" :disabled="opening || loading" @click="openAccount">
        <PhPlus :size="18" aria-hidden="true" />{{ t(opening ? 'common.loading' : 'dashboard.openAccount') }}
      </button>
    </header>

    <InlineAlert :message="errorCode ? t('errors.' + errorCode) : ''" />
    <InlineAlert :message="notice ? t('dashboard.openSuccess') : ''" tone="success" />
    <div v-if="loading" class="loading-panel" role="status">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="loadError" :code="loadError" @retry="loadAccounts" />
    <template v-else-if="accounts.length">
      <section class="balance-statement" aria-labelledby="balance-title">
        <div class="balance-statement__inner">
          <h2 id="balance-title">{{ t('dashboard.total') }}</h2>
          <p class="balance-amount">{{ totalAmount }}<span> ₸</span></p>
          <nav class="balance-actions">
            <RouterLink to="/transfer"><PhPaperPlaneTilt :size="18" aria-hidden="true" />{{ t('dashboard.quickTransfer') }}</RouterLink>
            <RouterLink to="/activity"><PhClockCounterClockwise :size="18" aria-hidden="true" />{{ t('dashboard.viewHistory') }}</RouterLink>
          </nav>
        </div>
      </section>

      <section class="ledger" aria-labelledby="accounts-title">
        <div class="ledger-title"><h2 id="accounts-title">{{ t('dashboard.accounts') }}</h2><span>{{ accounts.length }}</span></div>
        <article v-for="account in orderedAccounts" :key="account.id" class="ledger-entry">
          <span class="ledger-entry__icon" aria-hidden="true"><PhWallet :size="24" /></span>
          <div class="ledger-entry__details">
            <h3>{{ t(account.isPrimary ? 'dashboard.primary' : 'dashboard.accountNumber') }}</h3>
            <span class="ledger-entry__number" :aria-label="t('dashboard.accountNumber')">{{ account.accountNumber }}</span>
          </div>
          <div class="ledger-entry__money">
            <strong>{{ formatKzt(account.balanceMinor, locale) }}</strong>
            <span class="ledger-status" :class="{ 'ledger-status--blocked': account.status === 'blocked' }">{{ t('dashboard.' + account.status) }}</span>
          </div>
          <button v-if="!account.isPrimary && account.status === 'active'" class="text-link ledger-entry__primary" type="button" :disabled="Boolean(primaryBusy)" @click="setPrimary(account)">
            {{ t(primaryBusy === account.id ? 'common.loading' : 'dashboard.makePrimary') }}
          </button>
        </article>
        <a class="statement-link" href="/account-summary"><PhFileText :size="18" aria-hidden="true" />{{ t('dashboard.statement') }}</a>
      </section>
    </template>
    <section v-else class="empty-state empty-state--account">
      <PhWallet :size="40" aria-hidden="true" />
      <h2>{{ t('dashboard.emptyTitle') }}</h2>
      <p>{{ t('dashboard.emptyText') }} {{ t('dashboard.firstAccountHint') }}</p>
      <button class="button button--primary" type="button" :disabled="opening" @click="openAccount">
        {{ t(opening ? 'common.loading' : 'dashboard.openAccount') }}<PhPlus :size="18" aria-hidden="true" />
      </button>
    </section>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { PhClockCounterClockwise, PhFileText, PhPaperPlaneTilt, PhPlus, PhWallet } from '@phosphor-icons/vue';
import { apiRequest, apiErrorCode } from '../api.js';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt } from '../utils/format.js';
import { loadClientAccounts } from '../utils/clientAccounts.js';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';

const { t, locale } = useI18n();
const accounts = ref([]);
const loading = ref(true);
const opening = ref(false);
const primaryBusy = ref('');
const errorCode = ref('');
const loadError = ref('');
const notice = ref(false);
const firstName = computed(() => session.user?.firstName || session.user?.username || '');
const orderedAccounts = computed(() => [...accounts.value].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || b.createdAt.localeCompare(a.createdAt)));
const totalAmount = computed(() => {
  const minor = accounts.value.reduce((sum, account) => sum + account.balanceMinor, 0);
  return formatKzt(minor, locale.value).replace(/ ₸$/, '');
});

onMounted(loadAccounts);

async function loadAccounts() {
  loading.value = true;
  loadError.value = '';
  try {
    accounts.value = await loadClientAccounts();
  } catch (error) {
    loadError.value = apiErrorCode(error);
  } finally {
    loading.value = false;
  }
}

async function openAccount() {
  if (opening.value) return;
  opening.value = true;
  errorCode.value = '';
  notice.value = false;
  try {
    await apiRequest('/accounts', { method: 'POST', idempotent: true });
    notice.value = true;
    await loadAccounts();
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    opening.value = false;
  }
}

async function setPrimary(account) {
  if (primaryBusy.value) return;
  primaryBusy.value = account.id;
  errorCode.value = '';
  try {
    await apiRequest(`/accounts/${encodeURIComponent(account.id)}/primary`, { method: 'PUT' });
    accounts.value = accounts.value.map(item => ({ ...item, isPrimary: item.id === account.id }));
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    primaryBusy.value = '';
  }
}
</script>
