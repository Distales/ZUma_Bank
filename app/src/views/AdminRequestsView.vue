<template>
  <section class="page-content">
    <header class="page-heading page-heading--split"><div><h1>{{ t('admin.title') }}</h1><p>{{ t('admin.subtitle') }}</p></div><button class="button button--primary" type="button" v-if="canCreate" @click="showCreate = !showCreate">{{ showCreate ? t('common.cancel') : t('admin.create') }} <component :is="showCreate ? PhX : PhPlus" :size="17" aria-hidden="true" /></button></header>
    <InlineAlert :message="errorMessage" />
    <InlineAlert v-if="notice" :message="notice" tone="success" />
    <AdminUserLookup :select-target="showCreate && canCreate ? (form.type.includes('account') ? 'account' : 'user') : ''" @select="fillTarget" />

    <form v-if="canCreate && showCreate" class="panel admin-form" @submit.prevent="createRequest">
      <h2>{{ t('admin.create') }}</h2>
      <label class="field"><span>{{ t('fields.action') }}</span><select v-model="form.type"><option value="block_account">{{ t('admin.blockAccount') }}</option><option value="unblock_account">{{ t('admin.unblockAccount') }}</option><option value="credit_account">{{ t('admin.credit') }}</option><option value="debit_account">{{ t('admin.debit') }}</option><option value="block_client">{{ t('admin.blockClient') }}</option></select></label>
      <label v-if="form.type.includes('account')" class="field"><span>{{ label('account') }} · UUID</span><input v-model.trim="form.accountId" required /></label>
      <label v-if="form.type === 'block_client'" class="field"><span>{{ t('fields.targetId') }} · UUID</span><input v-model.trim="form.userId" required /></label>
      <label v-if="form.type === 'credit_account' || form.type === 'debit_account'" class="field"><span>{{ t('fields.amount') }}</span><div class="money-input"><MoneyField v-model="form.amount" placeholder="0,00" required /><span>₸</span></div></label>
      <label class="field"><span>{{ t('fields.reason') }}</span><textarea v-model.trim="form.reason" rows="3" maxlength="500" required /></label>
      <p class="section-note">{{ t('admin.approvalRule') }}</p>
      <div class="form-actions"><button class="button button--quiet" type="button" @click="showCreate = false">{{ t('common.cancel') }}</button><button class="button button--primary" type="submit" :disabled="creating">{{ creating ? t('common.loading') : t('admin.create') }}</button></div>
    </form>

    <CabinetFetchNotice v-if="loadError && !requests.length" :code="loadError" @retry="loadRequests()" />
    <div v-else class="admin-workspace">
      <section class="panel request-list" aria-labelledby="requests-heading">
        <div class="section-heading"><h2 id="requests-heading">{{ t('admin.queue') }}</h2><span class="count-badge">{{ requests.length }}</span></div>
        <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
        <p v-else-if="!requests.length" class="empty-copy">{{ t('admin.emptyText') }}</p>
        <button v-for="request in requests" :key="request.id" class="request-list__item" :class="{ selected: selectedId === request.id }" type="button" @click="selectRequest(request.id)">
          <span class="request-list__icon"><component :is="actionIcon(request.action.type)" :size="18" aria-hidden="true" /></span><span class="request-list__item-main"><strong>{{ actionLabel(request.action.type) }}</strong><small>{{ formatDate(request.createdAt, locale) }}</small></span><span class="pill" :class="`pill--${request.status}`">{{ t(`status.${request.status}`) }}</span>
        </button>
        <button v-if="cursor" class="text-link request-list__more" type="button" :disabled="loadingMore" @click="loadMore">{{ t('activity.loadMore') }} <PhArrowRight :size="16" aria-hidden="true" /></button>
      </section>

      <section v-if="selected" class="panel request-detail" aria-labelledby="request-title">
        <div class="request-detail__top"><div><p class="eyebrow">{{ t('admin.requestDetail', { id: selected.id.slice(0, 8) }) }}</p><h2 id="request-title">{{ actionLabel(selected.action.type) }}</h2></div><span class="pill" :class="`pill--${selected.status}`">{{ t(`status.${selected.status}`) }}</span></div>
        <dl class="detail-grid"><div><dt>{{ t('admin.initiator') }}</dt><dd>{{ identity(selected.initiatorUsername, selected.initiatorId) }}</dd></div><div><dt>{{ t('admin.created') }}</dt><dd>{{ formatDate(selected.createdAt, locale) }}</dd></div><div><dt>{{ t('admin.expires') }}</dt><dd>{{ formatDate(selected.expiresAt, locale) }}</dd></div><div><dt>{{ t('admin.approvals') }}</dt><dd>{{ approvalsCount }} / 2</dd></div></dl>
        <div class="request-action-summary"><strong>{{ t('admin.action') }}</strong><dl class="detail-grid"><div v-if="selected.action.accountId"><dt>{{ label('account') }}</dt><dd>{{ shortId(selected.action.accountId) }}</dd></div><div v-if="selected.targetUserId || selected.action.userId"><dt>{{ label('user') }}</dt><dd>{{ identity(selected.targetUsername, selected.targetUserId || selected.action.userId) }}</dd></div><div v-if="selected.action.amountMinor"><dt>{{ t('fields.amount') }}</dt><dd>{{ formatKzt(selected.action.amountMinor, locale) }}</dd></div><div v-if="selected.action.newRole"><dt>{{ t('fields.newRole') }}</dt><dd>{{ t(`status.${selected.action.newRole}`) }}</dd></div><div class="detail-grid__wide"><dt>{{ t('fields.reason') }}</dt><dd>{{ selected.action.reason }}</dd></div></dl></div>
        <div class="decision-list"><strong>{{ t('admin.decisions') }}</strong><div v-if="selected.decisions.length" v-for="decision in selected.decisions" :key="`${decision.reviewerId}-${decision.decidedAt}`" class="decision-row"><span class="decision-row__state" :class="`decision-row__state--${decision.type}`"><component :is="decision.type === 'approve' ? PhCheck : PhX" :size="16" aria-hidden="true" /></span><span>{{ identity(decision.reviewerUsername, decision.reviewerId) }}</span><span>{{ t(`status.${decision.type}`) }}</span><small>{{ formatDate(decision.decidedAt, locale) }}</small><p v-if="decision.reason">{{ decision.reason }}</p></div><p v-else class="empty-copy">{{ t('admin.noDecisions') }}</p></div>
        <div v-if="canDecide" class="decision-actions">
          <button class="button button--primary" type="button" :disabled="deciding" @click="decide('approve')">{{ deciding ? t('common.loading') : t('admin.approve') }} <PhCheck :size="17" aria-hidden="true" /></button>
          <form class="reject-form" @submit.prevent="decide('reject')"><input v-model.trim="rejectReason" :aria-label="t('admin.rejectReason')" :placeholder="t('admin.rejectReason')" maxlength="500" required /><button class="button button--danger" type="submit" :disabled="deciding || !rejectReason">{{ t('admin.reject') }}</button></form>
        </div>
        <p v-else-if="selected.status === 'pending' && selected.action.type === 'change_role'" class="section-note">{{ label('legacyRoleRequest') }}</p>
        <p v-else-if="selected.status === 'pending' && selected.initiatorId === session.user?.id" class="section-note">{{ t('admin.selfApproval') }}</p>
      </section>
      <section v-else class="panel request-detail request-detail--empty"><PhListChecks :size="32" aria-hidden="true" /><h2>{{ t('admin.selectRequest') }}</h2><p>{{ t('admin.selectRequestHint') }}</p></section>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { apiRequest, collectionItems, nextCursor, apiErrorCode } from '../api.js';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';
import { adminFeedbackLabel } from '../i18n/admin-feedback.js';
import { formatKzt, formatDate, parseKztToMinor } from '../utils/format.js';
import { PhArrowRight, PhCheck, PhIdentificationCard, PhListChecks, PhPlus, PhUser, PhWallet, PhX } from '@phosphor-icons/vue';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';
import MoneyField from '../components/MoneyField.vue';
import AdminUserLookup from '../components/AdminUserLookup.vue';

const { t, locale } = useI18n();
const label = (key) => adminFeedbackLabel(locale.value, key);
const requests = ref([]);
const cursor = ref(null);
const selected = ref(null);
const selectedId = ref('');
const loading = ref(true);
const loadingMore = ref(false);
const creating = ref(false);
const deciding = ref(false);
const showCreate = ref(false);
const canCreate = computed(() => session.user?.role === 'admin' && !loadError.value);
const errorCode = ref('');
const loadError = ref('');
const notice = ref('');
const rejectReason = ref('');
const defaultForm = () => ({ type: 'block_account', accountId: '', userId: '', amount: '', reason: '' });
const form = ref(defaultForm());
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const approvalsCount = computed(() => selected.value?.decisions?.filter((item) => item.type === 'approve').length || 0);
const hasDecided = computed(() => selected.value?.decisions?.some((item) => item.reviewerId === session.user?.id));
const canDecide = computed(() => selected.value?.status === 'pending' && selected.value.action.type !== 'change_role' && selected.value.initiatorId !== session.user?.id && !hasDecided.value && session.user?.role === 'admin');
let selectionRevision = 0;

onMounted(loadRequests);
async function loadRequests(more = false) {
  more ? loadingMore.value = true : loading.value = true;
  errorCode.value = '';
  loadError.value = '';
  try {
    const query = new URLSearchParams({ limit: '25' });
    if (more && cursor.value) query.set('cursor', cursor.value);
    const payload = await apiRequest(`/admin/requests?${query}`);
    const items = collectionItems(payload);
    requests.value = more ? [...requests.value, ...items] : items;
    cursor.value = nextCursor(payload);
  } catch (error) {
    if (more) errorCode.value = apiErrorCode(error);
    else loadError.value = apiErrorCode(error);
  }
  finally { loading.value = false; loadingMore.value = false; }
}
async function selectRequest(id, resetError = true) {
  const revision = ++selectionRevision;
  if (id !== selectedId.value) { selected.value = null; rejectReason.value = ''; }
  selectedId.value = id;
  if (resetError) errorCode.value = '';
  try {
    const request = await apiRequest(`/admin/requests/${encodeURIComponent(id)}`);
    if (revision === selectionRevision) updateRequest(request);
  } catch (error) {
    if (revision === selectionRevision && resetError) errorCode.value = apiErrorCode(error);
  }
}
function updateRequest(request) {
  if (selectedId.value === request.id) selected.value = request;
  requests.value = requests.value.map(item => item.id === request.id ? request : item);
}
function fillTarget(id) {
  const field = form.value.type.includes('account') ? 'accountId' : 'userId';
  form.value[field] = id;
}
function actionPayload() {
  const action = { type: form.value.type, reason: form.value.reason.trim() };
  if (form.value.type.includes('account')) action.accountId = form.value.accountId.trim();
  if (form.value.type === 'credit_account' || form.value.type === 'debit_account') action.amountMinor = parseKztToMinor(form.value.amount);
  if (form.value.type === 'block_client') action.userId = form.value.userId.trim();
  return action;
}
async function createRequest() {
  if (!canCreate.value) return;
  errorCode.value = '';
  notice.value = '';
  const action = actionPayload();
  if ((action.type === 'credit_account' || action.type === 'debit_account') && !action.amountMinor) { errorCode.value = 'VALIDATION_FAILED'; return; }
  creating.value = true;
  try {
    const request = await apiRequest('/admin/requests', { method: 'POST', body: action, idempotent: true });
    requests.value = [request, ...requests.value];
    selected.value = request;
    selectedId.value = request.id;
    showCreate.value = false;
    selectionRevision += 1;
    form.value = defaultForm();
    notice.value = t('admin.newRequest');
  } catch (error) { errorCode.value = apiErrorCode(error); }
  finally { creating.value = false; }
}
async function decide(type) {
  if (!canDecide.value || deciding.value) return;
  const id = selected.value.id;
  deciding.value = true;
  errorCode.value = '';
  try {
    const request = await apiRequest(`/admin/requests/${encodeURIComponent(id)}/decisions`, { method: 'POST', body: type === 'reject' ? { type, reason: rejectReason.value.trim() } : { type } });
    updateRequest(request);
    if (selectedId.value === id) rejectReason.value = '';
  } catch (error) {
    if (selectedId.value === id) {
      errorCode.value = apiErrorCode(error);
      await selectRequest(id, false);
    }
  }
  finally { deciding.value = false; }
}
function actionLabel(type) {
  const keys = { block_account: 'blockAccount', unblock_account: 'unblockAccount', credit_account: 'credit', debit_account: 'debit', block_client: 'blockClient', change_role: 'changeRole' };
  return t(`admin.${keys[type] || 'action'}`);
}
function actionIcon(type) { return type.includes('account') ? PhWallet : type === 'change_role' ? PhIdentificationCard : PhUser; }
function shortId(id = '') { return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id; }
function identity(username, id) {
  const text = username || shortId(id);
  return id === session.user?.id ? `${text} · ${t('admin.you')}` : text;
}
function loadMore() { return loadRequests(true); }
</script>
