<template>
  <section class="page-content">
    <header class="page-heading"><h1>{{ t('activity.title') }}</h1><p>{{ t('activity.subtitle') }}</p></header>
    <InlineAlert v-if="entries.length" :message="errorMessage" />
    <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="errorCode && !entries.length" :code="errorCode" @retry="load()" />
    <section v-else-if="entries.length" class="panel activity-panel" :aria-label="t('activity.title')">
      <article v-for="entry in entries" :key="entry.id" class="activity-row">
        <span class="activity-row__icon" :class="entry.direction === 'credit' ? 'activity-row__icon--in' : 'activity-row__icon--out'" aria-hidden="true"><component :is="entry.direction === 'credit' ? PhArrowDownLeft : PhArrowUpRight" :size="20" /></span>
        <div class="activity-row__main"><strong>{{ entry.kind === 'transfer' ? (entry.direction === 'credit' ? t('activity.incoming') : t('activity.outgoing')) : t(`activity.${entry.kind}`) }}</strong><small>{{ formatDate(entry.createdAt, locale) }} · {{ entry.accountId }}</small><small v-if="entry.feeMinor > 0">{{ t('transfer.fee') }}: {{ formatKzt(entry.feeMinor, locale) }}</small></div>
        <div class="activity-row__amount"><strong :class="entry.direction === 'credit' ? 'amount-positive' : ''">{{ entry.direction === 'credit' ? '+' : '−' }}{{ formatKzt(entry.amountMinor, locale) }}</strong><small>{{ t(`status.${entry.status}`) }}</small></div>
      </article>
      <button v-if="cursor" class="button button--quiet load-more" type="button" :disabled="loadingMore" @click="loadMore">{{ loadingMore ? t('common.loading') : t('activity.loadMore') }}</button>
    </section>
    <section v-else class="empty-state empty-state--compact"><PhClockCounterClockwise :size="34" aria-hidden="true" /><h2>{{ t('activity.emptyTitle') }}</h2><p>{{ t('activity.emptyText') }}</p><RouterLink to="/transfer" class="button button--primary">{{ t('dashboard.quickTransfer') }} <PhArrowRight :size="17" aria-hidden="true" /></RouterLink></section>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { apiRequest, collectionItems, nextCursor, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt, formatDate } from '../utils/format.js';
import { PhArrowDownLeft, PhArrowRight, PhArrowUpRight, PhClockCounterClockwise } from '@phosphor-icons/vue';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';

const { t, locale } = useI18n();
const entries = ref([]);
const cursor = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorCode = ref('');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');

onMounted(load);
async function load(more = false) {
  more ? loadingMore.value = true : loading.value = true;
  errorCode.value = '';
  try {
    const query = new URLSearchParams({ limit: '25' });
    if (more && cursor.value) query.set('cursor', cursor.value);
    const payload = await apiRequest(`/transactions?${query}`);
    entries.value = more ? [...entries.value, ...collectionItems(payload)] : collectionItems(payload);
    cursor.value = nextCursor(payload);
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    loading.value = false;
    loadingMore.value = false;
  }
}
function loadMore() { return load(true); }
</script>
