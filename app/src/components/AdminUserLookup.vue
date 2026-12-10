<template>
  <section class="panel technical-panel admin-user-lookup" :aria-busy="busy">
    <h2>{{ label('lookupUser') }}</h2>
    <form class="lookup-form" @submit.prevent="lookup()">
      <label class="field">
        <span>{{ label('lookupLabel') }}</span>
        <input v-model.trim="identifier" maxlength="64" autocomplete="off" spellcheck="false" required />
      </label>
      <button class="button button--quiet" :disabled="busy || !identifier" type="submit">
        {{ busy ? t('common.loading') : label('find') }}
      </button>
    </form>
    <InlineAlert :message="errorCode ? t(`errors.${errorCode}`) : ''" />

    <div v-if="user" class="lookup-result">
      <div class="lookup-row">
        <div class="lookup-identity">
          <strong>{{ user.username }} · {{ t(`status.${user.role}`) }}</strong>
          <small>ID · <code>{{ user.id }}</code></small>
          <small>{{ label(user.blocked ? 'blocked' : 'active') }}</small>
        </div>
        <div class="lookup-actions">
          <slot name="user-actions" :user="user" />
          <button v-if="selectTarget === 'user' && user.role !== 'superadmin'" class="button button--quiet" type="button" @click="emit('select', user.id)">
            {{ label('useUser') }}
          </button>
        </div>
      </div>
      <h3>{{ label('accountList') }}</h3>
      <ul v-if="user.accounts.length">
        <li v-for="account in user.accounts" :key="account.id" class="lookup-row">
          <div class="lookup-identity">
            <strong>{{ account.accountNumber }}</strong>
            <small>ID · <code>{{ account.id }}</code></small>
            <small>{{ label(account.status) }}<template v-if="account.isPrimary"> · {{ label('primary') }}</template> · {{ formatKzt(account.balanceMinor, locale) }}</small>
          </div>
          <div class="lookup-actions">
            <slot name="account-actions" :user="user" :account="account" />
            <button v-if="selectTarget === 'account' && account.status !== 'closed' && user.role !== 'superadmin'" class="button button--quiet" type="button" @click="emit('select', account.id)">
              {{ label('useAccount') }}
            </button>
          </div>
        </li>
      </ul>
      <p v-else class="empty-copy">{{ label('noAccounts') }}</p>
    </div>
  </section>
</template>

<script setup>
import { onUnmounted, ref, watch } from 'vue';
import { apiErrorCode, apiRequest } from '../api.js';
import { adminFeedbackLabel } from '../i18n/admin-feedback.js';
import { useI18n } from '../i18n/index.js';
import { formatKzt } from '../utils/format.js';
import InlineAlert from './InlineAlert.vue';

const props = defineProps({ selectedUser: String, selectTarget: String, revision: Number });
const emit = defineEmits(['select']);
const { t, locale } = useI18n();
const label = (key) => adminFeedbackLabel(locale.value, key);
const identifier = ref('');
const lastLookup = ref('');
const user = ref(null);
const busy = ref(false);
const errorCode = ref('');
let request;

async function lookup(value = identifier.value) {
  if (!value) return;
  request?.abort();
  const controller = new AbortController();
  request = controller;
  lastLookup.value = value;
  busy.value = true;
  user.value = null;
  errorCode.value = '';
  try {
    const result = await apiRequest('/admin/users?' + new URLSearchParams({ identifier: value }), { signal: controller.signal });
    if (!controller.signal.aborted) user.value = result;
  } catch (error) {
    if (!controller.signal.aborted) errorCode.value = apiErrorCode(error);
  } finally {
    if (request === controller) busy.value = false;
  }
}

watch(() => props.selectedUser, id => {
  if (!id) return;
  identifier.value = id;
  lookup(id);
});
watch(() => props.revision, () => lookup(lastLookup.value));
onUnmounted(() => request?.abort());
</script>

<style scoped>
.admin-user-lookup { display: grid; gap: .8rem; margin-block-end: 1rem; }
.lookup-form, .lookup-row { display: flex; flex-wrap: wrap; align-items: end; gap: .65rem 1rem; }
.lookup-form .field { flex: 1 1 14rem; }
.lookup-row { justify-content: space-between; align-items: center; padding-block: .6rem; border-top: 1px solid var(--line); }
.lookup-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.lookup-actions:empty { display: none; }
.lookup-result h3 { font-size: 1rem; margin-top: .8rem; }
.lookup-result ul { list-style: none; margin: 0; padding: 0; }
.lookup-identity { overflow-wrap: anywhere; min-width: 0; display: grid; gap: .2rem; }
.lookup-identity small { color: var(--muted); }
</style>
