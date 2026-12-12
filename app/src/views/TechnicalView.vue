<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('technical.title') }}</h1><p>{{ t('technical.subtitle') }}</p></header>
    <div class="technical-note"><PhShieldCheck :size="19" aria-hidden="true" /> {{ t('technical.notice') }}</div>
    <TechnicalUserList :revision="usersRevision" @select="prepareAction($event)" />
    <AdminUserLookup :revision="lookupRevision">
      <template #user-actions="{ user }">
        <button v-if="user.role !== 'superadmin'" class="button button--quiet" type="button" aria-haspopup="dialog" :disabled="busy" @click="prepareAction(user)">
          {{ t('technical.runAction') }}
        </button>
        <button v-if="user.role === 'client' && !user.blocked" class="button button--quiet" type="button" :disabled="busy" @click="prepareAction(user, 'open_account')">
          {{ label('open_account') }}
        </button>
      </template>
      <template #account-actions="{ user, account }">
        <button v-if="user.role === 'client' && !user.blocked && account.status === 'active'" class="button button--quiet" type="button" :disabled="busy" @click="prepareAction(user, 'set_account_balance', account.id)">
          {{ label('set_account_balance') }}
        </button>
        <button v-if="user.role !== 'superadmin' && account.status !== 'closed'" class="button button--danger" type="button" :disabled="busy" @click="prepareAction(user, 'delete_account', account.id)">
          {{ label('deleteAccount') }}
        </button>
      </template>
    </AdminUserLookup>
    <dialog ref="actionDialog" class="panel technical-dialog" aria-labelledby="technical-action-title" @cancel="busy && $event.preventDefault()" @close="actionRequest?.abort()">
      <div class="section-heading"><div><h2 id="technical-action-title">{{ t('technical.runAction') }}</h2><p>{{ actionUser?.username }} · {{ t('technical.actionDescription') }}</p></div><PhWrench :size="24" aria-hidden="true" /></div>
      <form class="form-grid" @submit.prevent="runAction">
        <label class="field form-grid__wide">
          <span>{{ t('fields.action') }}</span>
          <select v-model="action.type" required autofocus>
            <option value="" disabled>{{ t('fields.action') }}</option>
            <option value="block_account">{{ t('admin.blockAccount') }}</option>
            <option value="unblock_account">{{ t('admin.unblockAccount') }}</option>
            <option value="credit_account">{{ t('admin.credit') }}</option>
            <option value="debit_account">{{ t('admin.debit') }}</option>
            <option value="open_account">{{ label('open_account') }}</option>
            <option value="set_account_balance">{{ label('set_account_balance') }}</option>
            <option value="delete_account">{{ label('deleteAccount') }}</option>
            <option value="block_client">{{ t('admin.blockClient') }}</option>
            <option value="change_role">{{ t('admin.changeRole') }}</option>
            <option value="delete_user">{{ label('deleteUser') }}</option>
          </select>
        </label>
        <label v-if="accountTarget" class="field form-grid__wide">
          <span>{{ label('account') }}</span>
          <select v-model="action.accountId" required>
            <option value="" disabled>{{ t('fields.account') }}</option>
            <option v-for="account in actionAccounts" :key="account.id" :value="account.id">{{ account.accountNumber }} · {{ label(account.status) }}</option>
          </select>
        </label>
        <label v-if="action.type === 'change_role'" class="field"><span>{{ t('fields.newRole') }}</span><select v-model="action.newRole"><option value="client">{{ t('status.client') }}</option><option value="admin">{{ t('status.admin') }}</option></select></label>
        <label v-if="needsAmount" class="field"><span>{{ setsBalance ? label('newBalance') : t('fields.amount') }}</span><div class="money-input"><MoneyField v-model="action.amount" required /><span>₸</span></div></label>
        <label class="field form-grid__wide"><span>{{ t('fields.reason') }}</span><textarea v-model.trim="action.reason" rows="3" maxlength="500" required /></label>
        <label v-if="deleting" class="form-grid__wide technical-confirm"><input v-model="confirmedDelete" type="checkbox" required /> {{ label(action.type === 'delete_user' ? 'confirmDeleteUser' : 'confirmDeleteAccount') }}</label>
        <div class="form-actions form-grid__wide">
          <button class="button button--quiet" type="button" :disabled="busy" @click="actionDialog.close()">{{ t('common.close') }}</button>
          <button class="button" :class="deleting ? 'button--danger' : 'button--primary'" type="submit" :disabled="busy || notice || !action.type || (accountTarget && !action.accountId) || (deleting && !confirmedDelete)">{{ busy ? t('common.loading') : t('technical.runAction') }} <PhArrowRight :size="17" aria-hidden="true" /></button>
        </div>
        <div v-if="feedbackPanel === 'action'" class="form-grid__wide">
          <InlineAlert :message="errorMessage" />
          <InlineAlert v-if="notice" :message="notice" tone="success" />
        </div>
      </form>
    </dialog>
    <section class="panel technical-panel">
      <div class="section-heading"><div><h2>{{ t('technical.createAdmin') }}</h2><p>{{ t('technical.adminDescription') }}</p></div><PhUserPlus :size="24" aria-hidden="true" /></div>
      <form class="form-grid" @submit.prevent="createAdmin">
        <label class="field"><span>{{ t('fields.firstName') }}</span><input v-model.trim="admin.firstName" required maxlength="80" autocomplete="given-name" /></label>
        <label class="field"><span>{{ t('fields.lastName') }}</span><input v-model.trim="admin.lastName" required maxlength="80" autocomplete="family-name" /></label>
        <label class="field"><span>{{ t('fields.username') }}</span><input v-model.trim="admin.username" required maxlength="64" autocomplete="username" /></label>
        <label class="field"><span>{{ t('fields.phone') }}</span><input v-model="admin.phone" type="tel" inputmode="tel" pattern="\+7[0-9]{10}" placeholder="+7 7__ ___ __ __" @blur="admin.phone = formatPhoneInput(admin.phone)" required /></label>
        <label class="field form-grid__wide"><span>{{ t('fields.password') }}</span><input v-model="admin.password" type="password" autocomplete="new-password" required /></label>
        <button class="button button--primary form-grid__wide" type="submit" :disabled="busy">{{ busy ? t('common.loading') : t('technical.createAdmin') }} <PhArrowRight :size="17" aria-hidden="true" /></button>
        <div v-if="feedbackPanel === 'admin'" class="form-grid__wide">
          <InlineAlert :message="errorMessage" />
          <InlineAlert v-if="notice" :message="notice" tone="success" />
        </div>
      </form>
    </section>
  </section>
</template>

<script setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import { apiRequest, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { adminFeedbackLabel } from '../i18n/admin-feedback.js';
import { formatPhoneInput, parseKztToMinor } from '../utils/format.js';
import { PhArrowRight, PhShieldCheck, PhUserPlus, PhWrench } from '@phosphor-icons/vue';
import InlineAlert from '../components/InlineAlert.vue';
import TechnicalUserList from '../components/TechnicalUserList.vue';
import AdminUserLookup from '../components/AdminUserLookup.vue';
import MoneyField from '../components/MoneyField.vue';

const { t, locale } = useI18n();
const label = (key) => adminFeedbackLabel(locale.value, key);
const busy = ref(false);
const usersRevision = ref(0);
const lookupRevision = ref(0);
const actionDialog = ref(null);
const actionUser = ref(null);
const actionAccounts = computed(() => actionUser.value?.accounts?.filter(account => account.status !== 'closed') ?? []);
let actionRequest;
const notice = ref('');
const errorCode = ref('');
const feedbackPanel = ref('action');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const admin = ref({ firstName: '', lastName: '', username: '', phone: '', password: '' });
const action = ref({ type: 'block_account', accountId: '', userId: '', amount: '', newRole: 'client', reason: '' });
const accountActions = new Set(['block_account', 'unblock_account', 'credit_account', 'debit_account', 'set_account_balance', 'delete_account']);
const accountTarget = computed(() => accountActions.has(action.value.type));
const setsBalance = computed(() => action.value.type === 'set_account_balance');
const needsAmount = computed(() => setsBalance.value || ['credit_account', 'debit_account'].includes(action.value.type));
const deleting = computed(() => ['delete_user', 'delete_account'].includes(action.value.type));
const confirmedDelete = ref(false);
watch(() => [action.value.type, action.value.userId, action.value.accountId], () => { confirmedDelete.value = false; });

async function perform(panel, actionFn, successKey) {
  if (busy.value) return;
  busy.value = true;
  resetFeedback(panel);
  try { await actionFn(); notice.value = t(successKey); }
  catch (error) { errorCode.value = apiErrorCode(error); }
  finally { busy.value = false; }
}
function createAdmin() {
  return perform('admin', async () => {
    await apiRequest('/technical/admins', {
      method: 'POST', body: { ...admin.value, phone: formatPhoneInput(admin.value.phone) }, idempotent: true,
    });
    usersRevision.value += 1;
  }, 'technical.created');
}
function runAction() {
  if (busy.value || notice.value || !action.value.type || (deleting.value && !confirmedDelete.value)) return;
  const { type, reason, accountId, userId, amount, newRole } = action.value;
  const payload = { type, reason };
  if (accountTarget.value) payload.accountId = accountId;
  else payload.userId = userId;
  if (needsAmount.value) {
    const minor = parseKztToMinor(amount, { allowZero: setsBalance.value });
    if (minor === null) {
      resetFeedback('action');
      errorCode.value = 'VALIDATION_FAILED';
      return;
    }
    payload[setsBalance.value ? 'balanceMinor' : 'amountMinor'] = minor;
  }
  if (type === 'change_role') payload.newRole = newRole;
  return perform('action', async () => {
    await apiRequest('/technical/actions', { method: 'POST', body: payload, idempotent: true });
    lookupRevision.value += 1;
    if (payload.userId && type !== 'open_account') usersRevision.value += 1;
    confirmedDelete.value = false;
  }, 'technical.executed');
}
function resetFeedback(panel) {
  feedbackPanel.value = panel;
  errorCode.value = '';
  notice.value = '';
}
async function prepareAction(user, type = '', accountId = '') {
  if (busy.value || actionDialog.value.open) return;
  actionUser.value = user;
  Object.assign(action.value, { type, userId: user.id, accountId, amount: '', reason: '', newRole: 'client' });
  confirmedDelete.value = false;
  resetFeedback('action');
  actionDialog.value.showModal();
  if (user.accounts) return;
  actionRequest?.abort();
  const request = new AbortController();
  actionRequest = request;
  try {
    const result = await apiRequest('/admin/users?' + new URLSearchParams({ identifier: user.id }), { signal: request.signal });
    if (!request.signal.aborted) actionUser.value = result;
  } catch (error) {
    if (!request.signal.aborted) errorCode.value = apiErrorCode(error);
  }
}
onUnmounted(() => actionRequest?.abort());
</script>

<style scoped>
.technical-confirm { display: flex; align-items: baseline; gap: .55rem; }
.technical-dialog { width: min(38rem, calc(100% - 2rem)); max-height: calc(100dvh - 2rem); overflow: auto; color: var(--ink); }
.technical-dialog::backdrop { background: rgb(0 0 0 / .55); }
</style>
