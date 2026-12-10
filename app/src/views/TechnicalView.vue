<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('technical.title') }}</h1><p>{{ t('technical.subtitle') }}</p></header>
    <div class="technical-note"><PhShieldCheck :size="19" aria-hidden="true" /> {{ t('technical.notice') }}</div>
    <InlineAlert :message="errorMessage" />
    <InlineAlert v-if="notice" :message="notice" tone="success" />
    <TechnicalUserList :revision="usersRevision" @select="selectedUser = $event" />
    <AdminUserLookup :selected-user="selectedUser" :revision="lookupRevision" :select-target="action.type.includes('account') ? 'account' : 'user'" @select="fillTarget" />
    <section class="panel technical-panel">
      <div class="section-heading"><div><h2>{{ t('technical.createAdmin') }}</h2><p>{{ t('technical.adminDescription') }}</p></div><PhUserPlus :size="24" aria-hidden="true" /></div>
      <form class="form-grid" @submit.prevent="createAdmin">
        <label class="field"><span>{{ t('fields.firstName') }}</span><input v-model.trim="admin.firstName" required maxlength="80" autocomplete="given-name" /></label>
        <label class="field"><span>{{ t('fields.lastName') }}</span><input v-model.trim="admin.lastName" required maxlength="80" autocomplete="family-name" /></label>
        <label class="field"><span>{{ t('fields.username') }}</span><input v-model.trim="admin.username" required maxlength="64" autocomplete="username" /></label>
        <label class="field"><span>{{ t('fields.phone') }}</span><input v-model="admin.phone" type="tel" inputmode="tel" pattern="\+7[0-9]{10}" placeholder="+7 7__ ___ __ __" @blur="admin.phone = formatPhoneInput(admin.phone)" required /></label>
        <label class="field form-grid__wide"><span>{{ t('fields.password') }}</span><input v-model="admin.password" type="password" autocomplete="new-password" required /></label>
        <button class="button button--primary form-grid__wide" type="submit" :disabled="busy">{{ busy ? t('common.loading') : t('technical.createAdmin') }} <PhArrowRight :size="17" aria-hidden="true" /></button>
      </form>
    </section>
    <section class="panel technical-panel">
      <div class="section-heading"><div><h2>{{ t('technical.runAction') }}</h2><p>{{ t('technical.actionDescription') }}</p></div><PhWrench :size="24" aria-hidden="true" /></div>
      <form class="form-grid" @submit.prevent="runAction">
        <label class="field form-grid__wide"><span>{{ t('fields.action') }}</span><select v-model="action.type"><option value="block_account">{{ t('admin.blockAccount') }}</option><option value="unblock_account">{{ t('admin.unblockAccount') }}</option><option value="credit_account">{{ t('admin.credit') }}</option><option value="debit_account">{{ t('admin.debit') }}</option><option value="block_client">{{ t('admin.blockClient') }}</option><option value="change_role">{{ t('admin.changeRole') }}</option><option value="delete_account">{{ label('deleteAccount') }}</option><option value="delete_user">{{ label('deleteUser') }}</option></select></label>
        <label v-if="action.type.includes('account')" class="field form-grid__wide"><span>{{ t('fields.account') }} · UUID</span><input v-model.trim="action.accountId" required /></label>
        <label v-else class="field form-grid__wide"><span>{{ t('fields.targetId') }} · UUID</span><input v-model.trim="action.userId" required /></label>
        <label v-if="action.type === 'change_role'" class="field"><span>{{ t('fields.newRole') }}</span><select v-model="action.newRole"><option value="client">{{ t('status.client') }}</option><option value="admin">{{ t('status.admin') }}</option></select></label>
        <label v-if="action.type === 'credit_account' || action.type === 'debit_account'" class="field"><span>{{ t('fields.amount') }}</span><div class="money-input"><input v-model="action.amount" inputmode="decimal" required /><span>₸</span></div></label>
        <label class="field form-grid__wide"><span>{{ t('fields.reason') }}</span><textarea v-model.trim="action.reason" rows="3" maxlength="500" required /></label>
        <label v-if="deleting" class="form-grid__wide technical-confirm"><input v-model="confirmedDelete" type="checkbox" required /> {{ label(action.type === 'delete_user' ? 'confirmDeleteUser' : 'confirmDeleteAccount') }}</label>
        <button class="button form-grid__wide" :class="deleting ? 'button--danger' : 'button--primary'" type="submit" :disabled="busy || (deleting && !confirmedDelete)">{{ busy ? t('common.loading') : t('technical.runAction') }} <PhArrowRight :size="17" aria-hidden="true" /></button>
      </form>
    </section>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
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
const notice = ref('');
const errorCode = ref('');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const admin = ref({ firstName: '', lastName: '', username: '', phone: '', password: '' });
const action = ref({ type: 'block_account', accountId: '', userId: '', amount: '', newRole: 'client', reason: '' });
const deleting = computed(() => ['delete_user', 'delete_account'].includes(action.value.type));
const confirmedDelete = ref(false);
watch(() => [action.value.type, action.value.userId, action.value.accountId], () => { confirmedDelete.value = false; });

async function perform(actionFn, successKey) {
  busy.value = true;
  errorCode.value = '';
  notice.value = '';
  try { await actionFn(); notice.value = t(successKey); }
  catch (error) { errorCode.value = apiErrorCode(error); }
  finally { busy.value = false; }
}
function createAdmin() {
  return perform(async () => {
    await apiRequest('/technical/admins', {
      method: 'POST', body: { ...admin.value, phone: formatPhoneInput(admin.value.phone) }, idempotent: true,
    });
    usersRevision.value += 1;
  }, 'technical.created');
}
function runAction() {
  if (deleting.value && !confirmedDelete.value) return;
  const payload = { type: action.value.type, reason: action.value.reason.trim() };
  if (action.value.type.includes('account')) payload.accountId = action.value.accountId.trim();
  else payload.userId = action.value.userId.trim();
  if (['credit_account', 'debit_account'].includes(action.value.type)) payload.amountMinor = parseKztToMinor(action.value.amount);
  if (action.value.type === 'change_role') payload.newRole = action.value.newRole;
  if ((['credit_account', 'debit_account'].includes(action.value.type)) && !payload.amountMinor) { errorCode.value = 'VALIDATION_FAILED'; return; }
  return perform(async () => {
    await apiRequest('/technical/actions', { method: 'POST', body: payload, idempotent: true });
    lookupRevision.value += 1;
    if (payload.userId) usersRevision.value += 1;
    confirmedDelete.value = false;
  }, 'technical.executed');
}
function fillTarget(id) {
  const field = action.value.type.includes('account') ? 'accountId' : 'userId';
  action.value[field] = id;
}
</script>

<style scoped>
.technical-confirm { display: flex; align-items: baseline; gap: .55rem; }
</style>
