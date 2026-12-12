<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('transfer.title') }}</h1><p>{{ t('transfer.subtitle') }}</p></header>
    <InlineAlert :message="errorMessage" />
    <InlineAlert v-if="success" :message="t('transfer.success')" tone="success" />
    <InlineAlert v-if="recipientSaved" :message="t('recipients.saved')" tone="success" />
    <form v-if="saveOffer" class="panel transfer-panel" @submit.prevent="saveRecipient">
      <h2>{{ t('transfer.saveRecipient') }}</h2>
      <label class="field"><span>{{ t('fields.label') }} · {{ saveOffer.phone }}</span>
        <input v-model.trim="saveOffer.label" maxlength="80" :disabled="savingRecipient" required />
      </label>
      <InlineAlert :message="saveRecipientError ? t('errors.' + saveRecipientError) : ''" />
      <div class="transfer-panel__actions">
        <button type="button" class="button button--quiet" :disabled="savingRecipient" @click="saveOffer = null">{{ t('common.close') }}</button>
        <button type="submit" class="button button--primary" :disabled="savingRecipient">{{ t('common.save') }}</button>
      </div>
    </form>

    <div v-if="pendingTransfer" class="panel transfer-panel">
      <p role="status">{{ t('transfer.pending') }}</p>
      <p>{{ t('fields.amount') }} · {{ formatKzt(pendingTransfer.body.amountMinor, locale) }}</p>
      <button class="button button--primary" type="button" :disabled="sending" @click="createTransfer">
        {{ sending ? t('common.loading') : t('transfer.retryPending') }}
      </button>
    </div>
    <div v-else-if="loading" class="loading-panel" role="status">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="loadError" :code="loadError" @retry="load" />
    <section v-else-if="!accounts.length" class="empty-state"><PhWallet :size="34" aria-hidden="true" /><h2>{{ t(hasBlockedAccounts ? 'errors.ACCOUNT_BLOCKED' : 'transfer.noAccounts') }}</h2><RouterLink class="button button--primary" to="/dashboard">{{ t('dashboard.title') }} <PhArrowRight :size="17" aria-hidden="true" /></RouterLink></section>
    <form v-else class="panel transfer-panel" @submit.prevent="createTransfer">
      <div class="segmented-control" role="group" :aria-label="t('transfer.chooseRecipient')">
        <button type="button" :aria-pressed="targetMode === 'phone'" :class="{ active: targetMode === 'phone' }" @click="changeTargetMode('phone')">{{ t('transfer.phoneTransfer') }}</button>
        <button type="button" :aria-pressed="targetMode === 'own_account'" :class="{ active: targetMode === 'own_account' }" @click="changeTargetMode('own_account')">{{ t('transfer.ownTransfer') }}</button>
      </div>
      <label class="field"><span>{{ t('fields.account') }}</span>
        <select v-model="sourceAccountId" required><option value="" disabled>{{ t('transfer.noAccounts') }}</option><option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.accountNumber }} · {{ formatKzt(account.balanceMinor, locale) }}</option></select>
      </label>
      <div v-if="targetMode === 'phone'" class="transfer-recipient">
        <label class="field" for="transfer-recipient"><span>{{ t(selectedRecipient ? 'transfer.selectedRecipient' : 'fields.recipientPhone') }}</span>
          <input v-if="selectedRecipient" id="transfer-recipient" :value="selectedRecipient.label" readonly />
          <PhoneField v-else id="transfer-recipient" v-model="recipientPhone" allow-legacy required />
        </label>
        <button v-if="selectedRecipient" type="button" class="button button--quiet" @click="clearRecipient">{{ t('transfer.removeRecipient') }}</button>
        <label v-else-if="recipients.length" class="field">
          <span>{{ t('transfer.savedRecipients') }}</span>
          <select :value="savedRecipientId" @change="selectRecipient($event.target.value)">
            <option value="">{{ t('transfer.chooseSavedRecipient') }}</option>
            <option v-for="recipient in recipients" :key="recipient.id" :value="recipient.id">{{ recipient.label }} · {{ recipient.phone }}</option>
          </select>
        </label>
      </div>
      <label v-else class="field"><span>{{ t('transfer.toOwn') }}</span>
        <select v-model="targetAccountId" required><option value="" disabled>{{ t('transfer.chooseRecipient') }}</option><option v-for="account in ownTargets" :key="account.id" :value="account.id">{{ account.accountNumber }} · {{ formatKzt(account.balanceMinor, locale) }}</option></select>
      </label>
      <label class="field"><span>{{ t('fields.amount') }}</span><div class="money-input"><MoneyField v-model="amount" autocomplete="off" placeholder="0,00" required /><span>₸</span></div><small>{{ t('transfer.amountHint') }}</small></label>

      <div v-if="recipientPreview" class="transfer-person" aria-live="polite">
        <UserAvatar :src="recipientPreview.avatar || undefined" :name="recipientPreview.name" />
        <strong>{{ recipientPreview.name }}</strong>
      </div>

      <div v-if="quote" class="transfer-summary" aria-live="polite">
        <div><span>{{ t('fields.amount') }}</span><strong>{{ formatKzt(quote.amountMinor, locale) }}</strong></div>
        <div><span>{{ t('transfer.fee') }}</span><strong>{{ formatKzt(quote.feeMinor, locale) }}</strong></div>
        <div><span>{{ t('transfer.totalDebit') }}</span><strong>{{ formatKzt(quote.totalDebitMinor, locale) }}</strong></div>
        <div class="transfer-summary__receive"><span>{{ t('transfer.recipientGets') }}</span><strong>{{ formatKzt(quote.amountMinor, locale) }}</strong></div>
      </div>
      <p v-if="quote && quoteKey !== currentDraftKey" class="field-error">{{ t('transfer.quoteRefresh') }}</p>
      <div class="transfer-panel__actions">
        <button class="button button--quiet" type="button" :disabled="quoting || !validDraft" @click="calculateQuote">{{ quoting ? t('common.loading') : t('transfer.quote') }}</button>
        <button class="button button--primary" type="submit" :disabled="sending || savingRecipient || !quote || quoteKey !== currentDraftKey">{{ sending ? t('common.loading') : t('transfer.confirm') }} <PhArrowRight :size="17" aria-hidden="true" /></button>
      </div>
    </form>
    <p v-if="!loading && !loadError && accounts.length" class="security-note"><PhShieldCheck :size="18" aria-hidden="true" />{{ t('transfer.secureHint') }}</p>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { apiRequest, collectionItems, nextCursor, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt, formatPhoneInput, parseKztToMinor } from '../utils/format.js';
import { PhArrowRight, PhShieldCheck, PhWallet } from '@phosphor-icons/vue';
import { loadClientAccounts } from '../utils/clientAccounts.js';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';
import PhoneField from '../components/PhoneField.vue';
import MoneyField from '../components/MoneyField.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { session } from '../state/session.js';

const { t, locale } = useI18n();
const accounts = ref([]);
const recipients = ref([]);
const targetMode = ref('phone');
const sourceAccountId = ref('');
const targetAccountId = ref('');
const recipientPhone = ref('');
const savedRecipientId = ref('');
const selectedRecipient = computed(() => recipients.value.find(item => item.id === savedRecipientId.value));
const amount = ref('');
const quote = ref(null);
const quoteKey = ref('');
const currentDraftKey = computed(() => JSON.stringify(draftPayload()));
const loadError = ref('');
const loading = ref(true);
const hasBlockedAccounts = ref(false);
const errorCode = ref('');
const quoting = ref(false);
const sending = ref(false);
const success = ref(false);
const saveOffer = ref(null);
const recipientSaved = ref(false);
const savingRecipient = ref(false);
const saveRecipientError = ref('');
const pendingKey = `zuma:pending-transfer:${session.user.id}`;
const pendingTransfer = ref(null);
try {
  pendingTransfer.value = JSON.parse(sessionStorage.getItem(pendingKey));
} catch {
  // Storage can be blocked. The open page can still retry using its in-memory key.
}
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const ownTargets = computed(() => accounts.value.filter((account) => account.id !== sourceAccountId.value && account.status !== 'blocked'));
const amountMinor = computed(() => parseKztToMinor(amount.value));
const target = computed(() => targetMode.value === 'own_account'
  ? { type: 'own_account', accountId: targetAccountId.value }
  : { type: 'phone', phone: formatPhoneInput(selectedRecipient.value?.phone ?? recipientPhone.value, { allowLegacy: true }) });
const validDraft = computed(() => Boolean(sourceAccountId.value && amountMinor.value && (targetMode.value === 'own_account' ? targetAccountId.value : target.value.phone)));
const recipientPreview = computed(() => {
  if (quoteKey.value === currentDraftKey.value && quote.value?.recipient) return quote.value.recipient;
  const contact = selectedRecipient.value;
  if (contact) return { name: contact.label, avatar: `/api/v1/recipients/${contact.id}/avatar` };
});

watch(currentDraftKey, () => { success.value = false; }, { flush: 'sync' });
watch(sourceAccountId, () => {
  if (targetAccountId.value === sourceAccountId.value) targetAccountId.value = '';
});

onMounted(load);
async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    await refreshAccounts();
    sourceAccountId.value = accounts.value.find(account => account.isPrimary)?.id || accounts.value[0]?.id || '';
  } catch (error) {
    loadError.value = apiErrorCode(error);
  } finally {
    loading.value = false;
  }
  try {
    const list = [];
    let cursor = null;
    do {
      const params = new URLSearchParams({ limit: '100' });
      if (cursor) params.set('cursor', cursor);
      const page = await apiRequest('/recipients?' + params);
      list.push(...collectionItems(page));
      cursor = nextCursor(page);
    } while (cursor);
    recipients.value = list.filter(recipient => formatPhoneInput(recipient.phone, { allowLegacy: true }));
  } catch {
    // The phone field also accepts a number without any saved contacts.
    recipients.value = [];
  }
}

async function refreshAccounts() {
  const all = await loadClientAccounts();
  hasBlockedAccounts.value = all.some(account => account.status === 'blocked');
  accounts.value = all.filter(account => account.status === 'active');
}

function draftPayload() {
  return { sourceAccountId: sourceAccountId.value, target: target.value, amountMinor: amountMinor.value };
}
function selectRecipient(id) {
  savedRecipientId.value = id;
  recipientPhone.value = '';
}
async function clearRecipient() {
  selectRecipient('');
  await nextTick();
  document.getElementById('transfer-recipient')?.focus();
}
function changeTargetMode(mode) {
  targetMode.value = mode;
  targetAccountId.value = '';
  selectRecipient('');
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
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    quoting.value = false;
  }
}
async function createTransfer() {
  if (sending.value || savingRecipient.value) return;
  if (!pendingTransfer.value) {
    if (!validDraft.value || !quote.value || quoteKey.value !== currentDraftKey.value) return;
    pendingTransfer.value = {
      key: crypto.randomUUID(),
      body: { ...draftPayload(), expectedFeeMinor: quote.value.feeMinor },
    };
    // Persist before sending so a dropped response or page reload can replay the same operation.
    try { sessionStorage.setItem(pendingKey, JSON.stringify(pendingTransfer.value)); } catch {}
  }
  sending.value = true;
  errorCode.value = '';
  success.value = false;
  saveOffer.value = null;
  recipientSaved.value = false;
  saveRecipientError.value = '';
  try {
    const { key, body } = pendingTransfer.value;
    const transfer = await apiRequest('/transfers', { method: 'POST', body, headers: { 'Idempotency-Key': key } });
    const phone = body.target.phone;
    if (phone && !recipients.value.some(contact => contact.phone === phone)) {
      const name = transfer.recipientName || quote.value?.recipient?.name || phone;
      saveOffer.value = { phone, label: [...name].slice(0, 80).join('') };
    }
    clearPendingTransfer();
    quote.value = null;
    quoteKey.value = '';
    amount.value = '';
    selectRecipient('');
    success.value = true;
    // A refresh failure does not change the acknowledged outcome of the transfer.
    await refreshAccounts().catch(() => {});
  } catch (error) {
    errorCode.value = apiErrorCode(error);
    if (['ACCOUNT_NOT_FOUND', 'ACCOUNT_BLOCKED', 'RECIPIENT_NOT_FOUND', 'RECIPIENT_NO_PRIMARY_ACCOUNT',
      'INSUFFICIENT_FUNDS', 'QUOTE_CHANGED', 'VALIDATION_FAILED', 'SAME_ACCOUNT', 'SELF_PHONE_TRANSFER'].includes(errorCode.value)) {
      clearPendingTransfer();
      quote.value = null;
    }
  } finally {
    sending.value = false;
  }
}

async function saveRecipient() {
  if (!saveOffer.value || savingRecipient.value) return;
  savingRecipient.value = true;
  saveRecipientError.value = '';
  try {
    const contact = await apiRequest('/recipients', { method: 'POST', body: saveOffer.value });
    recipients.value = [...recipients.value, contact];
    recipientSaved.value = true;
    saveOffer.value = null;
  } catch (error) {
    const code = apiErrorCode(error);
    if (code === 'RECIPIENT_ALREADY_SAVED') {
      recipientSaved.value = true;
      saveOffer.value = null;
    } else saveRecipientError.value = code;
  } finally {
    savingRecipient.value = false;
  }
}

function clearPendingTransfer() {
  pendingTransfer.value = null;
  try { sessionStorage.removeItem(pendingKey); } catch {}
}
</script>

<style scoped>
.transfer-recipient { display: grid; gap: .75rem; }
.transfer-recipient > button { justify-self: start; }
.transfer-person { display: flex; align-items: center; gap: .65rem; }
</style>
