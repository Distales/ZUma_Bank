<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('technical.title') }}</h1><p>{{ t('technical.subtitle') }}</p></header>
    <div class="technical-note"><PhShieldCheck :size="19" aria-hidden="true" /> {{ t('technical.notice') }}</div>
    <TechnicalUserList :revision="usersRevision" @select="selectUser" />
    <AdminUserLookup :selected-user="selectedUser" :revision="lookupRevision" :select-target="accountTarget ? 'account' : 'user'" @select="fillTarget">
      <template #user-actions="{ user }">
        <button v-if="user.role === 'client' && !user.blocked" class="button button--quiet" type="button" :disabled="busy" @click="prepareAction('open_account', user.id)">
          {{ label('open_account') }}
        </button>
      </template>
      <template #account-actions="{ user, account }">
        <button v-if="user.role === 'client' && !user.blocked && account.status === 'active'" class="button button--quiet" type="button" :disabled="busy" @click="prepareAction('set_account_balance', user.id, account.id)">
          {{ label('set_account_balance') }}
        </button>
        <button v-if="user.role !== 'superadmin' && account.status !== 'closed'" class="button button--danger" type="button" :disabled="busy" @click="prepareAction('delete_account', user.id, account.id)">
          {{ label('deleteAccount') }}
        </button>
      </template>
    </AdminUserLookup>
    <section class="panel technical-panel">
      <div class="section-heading"><div><h2 ref="actionHeading" tabindex="-1">{{ t('technical.runAction') }}</h2><p>{{ t('technical.actionDescription') }}</p></div><PhWrench :size="24" aria-hidden="true" /></div>
      <form class="form-grid" @submit.prevent="runAction">
        <label class="field form-grid__wide">
          <span>{{ t('fields.action') }}</span>
          <select v-model="action.type">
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
        <label v-if="accountTarget" class="field form-grid__wide"><span>{{ label('account') }} · UUID</span><input v-model.trim="action.accountId" required /></label>
        <label v-else class="field form-grid__wide"><span>{{ label('user') }} · UUID</span><input v-model.trim="action.userId" required /></label>
        <label v-if="action.type === 'change_role'" class="field"><span>{{ t('fields.newRole') }}</span><select v-model="action.newRole"><option value="client">{{ t('status.client') }}</option><option value="admin">{{ t('status.admin') }}</option></select></label>
        <label v-if="needsAmount" class="field"><span>{{ setsBalance ? label('newBalance') : t('fields.amount') }}</span><div class="money-input"><input v-model="action.amount" inputmode="decimal" required /><span>₸</span></div></label>
        <label class="field form-grid__wide"><span>{{ t('fields.reason') }}</span><textarea v-model.trim="action.reason" rows="3" maxlength="500" required /></label>
        <label v-if="deleting" class="form-grid__wide technical-confirm"><input v-model="confirmedDelete" type="checkbox" required /> {{ label(action.type === 'delete_user' ? 'confirmDeleteUser' : 'confirmDeleteAccount') }}</label>
        <button class="button form-grid__wide" :class="deleting ? 'button--danger' : 'button--primary'" type="submit" :disabled="busy || (deleting && !confirmedDelete)">{{ busy ? t('common.loading') : t('technical.runAction') }} <PhArrowRight :size="17" aria-hidden="true" /></button>
        <div v-if="feedbackPanel === 'action'" class="form-grid__wide">
          <InlineAlert :message="errorMessage" />
          <InlineAlert v-if="notice" :message="notice" tone="success" />
        </div>
      </form>
    </section>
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
import { computed, nextTick, ref, watch } from 'vue';
import { apiRequest, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { adminFeedbackLabel } from '../i18n/admin-feedback.js';
import { formatPhoneInput, parseKztToMinor } from '../utils/format.js';
import { PhArrowRight, PhShieldCheck, PhUserPlus, PhWrench } from '@phosphor-icons/vue';
import InlineAlert from '../components/InlineAlert.vue';
import TechnicalUserList from '../components/TechnicalUserList.vue';
import AdminUserLookup from '../components/AdminUserLookup.vue';

const { t, locale } = useI18n();
const label = (key) => adminFeedbackLabel(locale.value, key);
const busy = ref(false);
const usersRevision = ref(0);
const lookupRevision = ref(0);
const selectedUser = ref('');
const actionHeading = ref(null);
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
  if (busy.value || (deleting.value && !confirmedDelete.value)) return;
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
function fillTarget(id) {
  const field = accountTarget.value ? 'accountId' : 'userId';
  action.value[field] = id;
}
function selectUser(id) {
  if (id !== selectedUser.value) {
    action.value.userId = '';
    action.value.accountId = '';
  }
  selectedUser.value = id;
}
function resetFeedback(panel) {
  feedbackPanel.value = panel;
  errorCode.value = '';
  notice.value = '';
}
async function prepareAction(type, userId, accountId = '') {
  Object.assign(action.value, { type, userId, accountId, amount: '', reason: '' });
  confirmedDelete.value = false;
  resetFeedback('action');
  await nextTick();
  actionHeading.value?.focus();
}
</script>

<style scoped>
.technical-confirm { display: flex; align-items: baseline; gap: .55rem; }
</style>
