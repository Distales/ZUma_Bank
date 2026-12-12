<template>
  <section class="page-content">
    <header class="page-heading"><h1>{{ t('activity.title') }}</h1><p>{{ t('activity.subtitle') }}</p></header>
    <InlineAlert v-if="entries.length" :message="errorMessage" />
    <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="errorCode && !entries.length" :code="errorCode" @retry="load()" />
    <section v-else-if="entries.length" class="panel activity-panel" :aria-label="t('activity.title')">
      <button v-for="entry in entries" :key="entry.id" type="button" class="activity-row" aria-haspopup="dialog" @click="openReceipt(entry)">
        <UserAvatar v-if="counterpartyAvatar(entry)" :src="counterpartyAvatar(entry)">
          <component :is="entry.direction === 'credit' ? PhArrowDownLeft : PhArrowUpRight" :size="20" />
        </UserAvatar>
        <span v-else class="activity-row__icon" :class="entry.direction === 'credit' ? 'activity-row__icon--in' : 'activity-row__icon--out'" aria-hidden="true">
          <component :is="entry.direction === 'credit' ? PhArrowDownLeft : PhArrowUpRight" :size="20" />
        </span>
        <span class="activity-row__main">
          <strong>{{ operationTitle(entry) }}</strong>
          <small v-if="counterparty(entry)">{{ counterparty(entry) }}</small>
          <time :datetime="entry.createdAt">{{ formatDate(entry.createdAt, locale) }}</time>
        </span>
        <span class="activity-row__amount">
          <strong :class="entry.direction === 'credit' ? 'amount-positive' : ''">{{ signedAmount(entry) }}</strong>
          <small>{{ t(`status.${entry.status}`) }}</small>
        </span>
        <PhCaretRight class="activity-row__open" :size="17" aria-hidden="true" />
      </button>
      <button v-if="cursor" class="button button--quiet load-more" type="button" :disabled="loadingMore" @click="loadMore">{{ loadingMore ? t('common.loading') : t('activity.loadMore') }}</button>
    </section>
    <section v-else class="empty-state empty-state--compact"><PhClockCounterClockwise :size="34" aria-hidden="true" /><h2>{{ t('activity.emptyTitle') }}</h2><p>{{ t('activity.emptyText') }}</p><RouterLink to="/transfer" class="button button--primary">{{ t('dashboard.quickTransfer') }} <PhArrowRight :size="17" aria-hidden="true" /></RouterLink></section>
    <dialog ref="receiptDialog" class="activity-receipt" aria-labelledby="activity-receipt-title" @close="selected = null">
      <div v-if="selected">
        <header class="activity-receipt__header">
          <h2 id="activity-receipt-title">{{ t('activity.receipt') }}</h2>
          <form method="dialog">
            <button type="submit" class="icon-button" :aria-label="t('common.close')" autofocus><PhX :size="19" aria-hidden="true" /></button>
          </form>
        </header>
        <p v-if="selected.kind !== 'transfer'" class="activity-receipt__type">{{ operationTitle(selected) }}</p>
        <UserAvatar v-else-if="counterpartyAvatar(selected)" :src="counterpartyAvatar(selected)" :name="counterparty(selected) || ''" />
        <dl class="activity-receipt__data">
          <div><dt>{{ t('activity.amount') }}</dt><dd class="activity-receipt__sum">{{ signedAmount(selected) }}</dd></div>
          <div><dt>{{ t('transfer.fee') }}</dt><dd>{{ formatKzt(selected.receipt.feeMinor, locale) }}</dd></div>
          <div><dt>{{ t('activity.sender') }}</dt><dd>{{ senderName(selected) }}</dd></div>
          <div><dt>{{ t('activity.recipient') }}</dt><dd>{{ recipientName(selected) }}</dd></div>
          <div><dt>{{ t('activity.sourceAccount') }}</dt><dd>{{ maskedAccount(selected.receipt.sourceAccountLast4) }}</dd></div>
          <div><dt>{{ t('activity.targetAccount') }}</dt><dd>{{ maskedAccount(selected.receipt.targetAccountLast4) }}</dd></div>
          <div><dt>{{ t('activity.direction') }}</dt><dd>{{ directionLabel(selected.receipt.direction) }}</dd></div>
          <div><dt>{{ t('activity.status') }}</dt><dd>{{ t(`status.${selected.status}`) }}</dd></div>
          <div class="activity-receipt__date">
            <dt>{{ t('activity.date') }}</dt><dd><time :datetime="selected.createdAt">{{ formatDate(selected.createdAt, locale) }}</time></dd>
          </div>
        </dl>
      </div>
    </dialog>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { apiRequest, collectionItems, nextCursor, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt, formatDate } from '../utils/format.js';
import { PhArrowDownLeft, PhArrowRight, PhArrowUpRight, PhCaretRight, PhClockCounterClockwise, PhX } from '@phosphor-icons/vue';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';
import UserAvatar from '../components/UserAvatar.vue';

const { t, locale } = useI18n();
const entries = ref([]);
const cursor = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorCode = ref('');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const selected = ref(null);
const receiptDialog = ref(null);

function counterpartyAvatar(entry) {
  if (['incoming', 'outgoing'].includes(entry.receipt.direction)) return `/api/v1/transactions/${entry.operationId}/avatar`;
}

const directionKeys = {
  incoming: 'activity.incomingTransfer',
  outgoing: 'activity.outgoingTransfer',
  own_account: 'transfer.ownTransfer',
  credit: 'activity.incoming',
  debit: 'activity.outgoing',
};

function directionLabel(direction) { return t(directionKeys[direction]); }
function operationTitle(entry) {
  return entry.kind === 'transfer' ? directionLabel(entry.receipt.direction) : t(`activity.${entry.kind}`);
}
function signedAmount(entry) {
  return (entry.direction === 'credit' ? '+' : '−') + formatKzt(entry.amountMinor, locale.value);
}
function counterparty(entry) {
  if (entry.receipt.direction === 'incoming') return entry.receipt.senderName;
  if (entry.receipt.direction === 'outgoing') return entry.receipt.recipientName;
  return null;
}
function senderName(entry) {
  return entry.receipt.senderName || (entry.receipt.direction === 'credit' ? t('activity.bank') : '—');
}
function recipientName(entry) {
  return entry.receipt.recipientName || (entry.receipt.direction === 'debit' ? t('activity.bank') : '—');
}
function maskedAccount(last4) { return last4 ? `•••• ${last4}` : '—'; }
async function openReceipt(entry) {
  selected.value = entry;
  await nextTick();
  receiptDialog.value?.showModal();
}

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

<style scoped>
.activity-row {
  width: 100%; color: var(--ink); background: transparent; border: 0; border-bottom: 1px solid var(--line);
  text-align: start; font: inherit; cursor: pointer;
}
.activity-row:hover, .activity-row:focus-visible { background: var(--cabinet-tint); }
.activity-row__main, .activity-row__amount { overflow-wrap: anywhere; }
.activity-row time { color: var(--muted); font-size: .8rem; }
.activity-row__open { flex-shrink: 0; color: var(--muted); }
.activity-receipt {
  width: min(30rem, calc(100% - 2rem)); max-height: calc(100dvh - 2rem); box-sizing: border-box;
  padding: clamp(1rem, 5vw, 1.6rem); overflow: auto; border: 1px solid var(--line);
  border-radius: 1rem; color: var(--ink); background: var(--canvas); box-shadow: 0 16px 44px #17201735;
}
.activity-receipt::backdrop { background: #10191490; }
.activity-receipt__header { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.activity-receipt__header h2 { margin: 0; }
.activity-receipt__type { margin: .4rem 0 1rem; color: var(--muted); }
.activity-receipt__data { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; margin: 1rem 0 0; }
.activity-receipt__data dt { color: var(--muted); font-size: .85rem; }
.activity-receipt__data dd { margin: .25rem 0 0; overflow-wrap: anywhere; }
.activity-receipt__sum { font-weight: 650; }
.activity-receipt__date { grid-column: 1 / -1; }
</style>
