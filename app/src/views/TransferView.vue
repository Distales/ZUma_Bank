<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><p class="eyebrow">KZT · ₸</p><h1>{{ t('transfer.title') }}</h1><p>{{ t('transfer.subtitle') }}</p></header>
    <InlineAlert :message="errorMessage" />
    <InlineAlert v-if="success" :message="t('transfer.success')" tone="success" />

    <form class="panel transfer-panel" @submit.prevent="createTransfer">
      <div class="segmented-control" role="group" :aria-label="t('transfer.chooseRecipient')">
        <button type="button" :class="{ active: targetMode === 'phone' }" @click="changeTargetMode('phone')">{{ t('transfer.phoneTransfer') }}</button>
        <button type="button" :class="{ active: targetMode === 'own_account' }" @click="changeTargetMode('own_account')">{{ t('transfer.ownTransfer') }}</button>
      </div>
      <label class="field"><span>{{ t('fields.account') }}</span>
        <select v-model="sourceAccountId" required><option value="" disabled>{{ t('transfer.noAccounts') }}</option><option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.accountNumber }} · {{ formatKzt(account.balanceMinor, locale) }}</option></select>
      </label>
      <label v-if="targetMode === 'phone'" class="field"><span>{{ t('fields.recipientPhone') }}</span>
        <input v-model="recipientPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 7__ ___ __ __" pattern="\+7[0-9]{10}" list="saved-recipients" required @blur="recipientPhone = formatPhoneInput(recipientPhone)" />
        <datalist id="saved-recipients"><option v-for="recipient in recipients" :key="recipient.id" :value="recipient.phone">{{ recipient.label }}</option></datalist>
      </label>
      <label v-else class="field"><span>{{ t('transfer.toOwn') }}</span>
        <select v-model="targetAccountId" required><option value="" disabled>{{ t('transfer.chooseRecipient') }}</option><option v-for="account in ownTargets" :key="account.id" :value="account.id">{{ account.accountNumber }} · {{ formatKzt(account.balanceMinor, locale) }}</option></select>
      </label>
      <label class="field"><span>{{ t('fields.amount') }}</span><div class="money-input"><input v-model="amount" inputmode="decimal" autocomplete="off" placeholder="0,00" required /><span>₸</span></div><small>{{ t('transfer.amountHint') }}</small></label>

      <div v-if="quote" class="transfer-summary" aria-live="polite">
        <div><span>{{ t('fields.amount') }}</span><strong>{{ formatKzt(quote.amountMinor, locale) }}</strong></div>
        <div><span>{{ t('transfer.fee') }}</span><strong>{{ formatKzt(quote.feeMinor, locale) }}</strong></div>
        <div><span>{{ t('transfer.totalDebit') }}</span><strong>{{ formatKzt(quote.totalDebitMinor, locale) }}</strong></div>
        <div class="transfer-summary__receive"><span>{{ t('transfer.recipientGets') }}</span><strong>{{ formatKzt(quote.amountMinor, locale) }}</strong></div>
      </div>
      <p v-if="quote && quoteKey !== currentDraftKey" class="field-error">{{ t('transfer.quoteRefresh') }}</p>
      <div class="transfer-panel__actions">
        <button class="button button--quiet" type="button" :disabled="quoting || !validDraft" @click="calculateQuote">{{ quoting ? t('common.loading') : t('transfer.quote') }}</button>
        <button class="button button--primary" type="submit" :disabled="sending || !quote || quoteKey !== currentDraftKey">{{ sending ? t('common.loading') : t('transfer.confirm') }} <span aria-hidden="true">→</span></button>
      </div>
    </form>
    <p class="security-note"><span aria-hidden="true">◇</span>{{ t('transfer.secureHint') }}</p>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { apiRequest, collectionItems, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt, formatPhoneInput, parseKztToMinor } from '../utils/format.js';
import InlineAlert from '../components/InlineAlert.vue';

const { t, locale } = useI18n();
const accounts = ref([]);
const recipients = ref([]);
const targetMode = ref('phone');
const sourceAccountId = ref('');
const targetAccountId = ref('');
const recipientPhone = ref('');
const amount = ref('');
const quote = ref(null);
const quoteKey = ref('');
const currentDraftKey = ref('');
const errorCode = ref('');
const quoting = ref(false);
const sending = ref(false);
const success = ref(false);
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const ownTargets = computed(() => accounts.value.filter((account) => account.id !== sourceAccountId.value && account.status !== 'blocked'));
const amountMinor = computed(() => parseKztToMinor(amount.value));
const target = computed(() => targetMode.value === 'own_account'
  ? { type: 'own_account', accountId: targetAccountId.value }
  : { type: 'phone', phone: formatPhoneInput(recipientPhone.value) });
const validDraft = computed(() => Boolean(sourceAccountId.value && amountMinor.value && (targetMode.value === 'own_account' ? targetAccountId.value : /^\+7\d{10}$/.test(target.value.phone))));

watch([sourceAccountId, targetMode, targetAccountId, recipientPhone, amount], () => {
  currentDraftKey.value = JSON.stringify(draftPayload());
  success.value = false;
});
onMounted(async () => {
  try {
    const [accountsPayload, recipientsPayload] = await Promise.all([apiRequest('/accounts'), apiRequest('/recipients')]);
    accounts.value = collectionItems(accountsPayload);
    recipients.value = collectionItems(recipientsPayload);
    sourceAccountId.value = accounts.value.find((account) => account.isPrimary)?.id || accounts.value[0]?.id || '';
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  }
});

function draftPayload() {
  return { sourceAccountId: sourceAccountId.value, target: target.value, amountMinor: amountMinor.value };
}
function changeTargetMode(mode) {
  targetMode.value = mode;
  targetAccountId.value = '';
  recipientPhone.value = '';
  quote.value = null;
  quoteKey.value = '';
}
async function calculateQuote() {
  if (!validDraft.value) return;
  quoting.value = true;
  errorCode.value = '';
  quote.value = null;
  try {
    const draft = draftPayload();
    quote.value = await apiRequest('/transfers/quote', { method: 'POST', body: draft });
    quoteKey.value = JSON.stringify(draft);
    currentDraftKey.value = quoteKey.value;
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    quoting.value = false;
  }
}
async function createTransfer() {
  if (!validDraft.value || !quote.value || quoteKey.value !== currentDraftKey.value) return;
  sending.value = true;
  errorCode.value = '';
  success.value = false;
  try {
    const draft = draftPayload();
    await apiRequest('/transfers', { method: 'POST', body: { ...draft, expectedFeeMinor: quote.value.feeMinor }, idempotent: true });
    quote.value = null;
    quoteKey.value = '';
    amount.value = '';
    recipientPhone.value = '';
    success.value = true;
    const refreshed = await apiRequest('/accounts');
    accounts.value = collectionItems(refreshed);
  } catch (error) {
    errorCode.value = apiErrorCode(error);
    if (['FEE_CHANGED', 'INSUFFICIENT_FUNDS'].includes(errorCode.value)) quote.value = null;
  } finally {
    sending.value = false;
  }
}
</script>
