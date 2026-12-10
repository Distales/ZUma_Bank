<template>
  <section class="page-content">
    <header class="page-heading"><h1>{{ journal === 'developer' ? label('developerJournal') : t('admin.auditTitle') }}</h1><p v-if="journal === 'regular'">{{ t('admin.auditText') }}</p></header>
    <div v-if="isSuperadmin" class="journal-switch">
      <button v-for="name in ['regular', 'developer']" :key="name" type="button" class="button" :class="journal === name ? 'button--primary' : 'button--quiet'" :aria-pressed="journal === name" @click="selectJournal(name)">
        {{ label(name === 'regular' ? 'regularJournal' : 'developerJournal') }}
      </button>
    </div>
    <InlineAlert v-if="entries.length" :message="errorMessage" />
    <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="errorCode && !entries.length" :code="errorCode" @retry="load()" />
    <section v-else-if="entries.length" class="panel audit-list">
      <template v-for="entry in entries" :key="entry.id">
        <details v-if="isSuperadmin" class="audit-event">
          <summary class="audit-summary">
            <strong>{{ actionText(entry.action) }}</strong>
            <time :datetime="entry.createdAt">{{ formatDate(entry.createdAt, locale) }}</time>
          </summary>
          <dl class="detail-grid audit-event__detail">
            <div><dt>{{ t('admin.actor') }}</dt><dd>{{ entry.actorUsername || label('noTarget') }} <code>{{ entry.actorId }}</code></dd></div>
            <div><dt>{{ t('admin.target') }}</dt><dd>{{ entry.targetUsername || label('noTarget') }} <code v-if="entry.targetId">{{ entry.targetId }}</code></dd></div>
            <div v-if="entry.targetType"><dt>{{ label('targetType') }}</dt><dd>{{ label(entry.targetType) }}</dd></div>
            <div><dt>{{ label('outcome') }}</dt><dd>{{ label(entry.outcome) }}</dd></div>
            <div v-if="entry.requestId"><dt>{{ label('request') }}</dt><dd><code>{{ entry.requestId }}</code></dd></div>
            <div v-if="entry.operationId"><dt>{{ label('operation') }}</dt><dd><code>{{ entry.operationId }}</code></dd></div>
            <div v-if="entry.reason" class="detail-grid__wide"><dt>{{ t('fields.reason') }}</dt><dd>{{ entry.reason }}</dd></div>
          </dl>
        </details>
        <article v-else class="audit-row"><span class="audit-row__mark"><PhNotebook :size="19" aria-hidden="true" /></span><div><strong>{{ actionText(entry.action) }}</strong><small>{{ t('admin.actor') }}: {{ shortId(entry.actorId) }} · {{ t('admin.target') }}: {{ shortId(entry.targetId) }}</small></div><time :datetime="entry.createdAt">{{ formatDate(entry.createdAt, locale) }}</time></article>
      </template>
      <button v-if="cursor" class="button button--quiet load-more" type="button" :disabled="loadingMore" @click="loadMore">{{ t('activity.loadMore') }}</button>
    </section>
    <section v-else class="empty-state empty-state--compact"><PhNotebook :size="34" aria-hidden="true" /><h2>{{ t('admin.noAudit') }}</h2><p>{{ t('admin.auditText') }}</p></section>
  </section>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { apiRequest, collectionItems, nextCursor, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { adminFeedbackLabel } from '../i18n/admin-feedback.js';
import { session } from '../state/session.js';
import { formatDate } from '../utils/format.js';
import { PhNotebook } from '@phosphor-icons/vue';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';

const { t, locale } = useI18n();
const label = (key, fallback) => adminFeedbackLabel(locale.value, key, fallback);
const isSuperadmin = computed(() => session.user?.role === 'superadmin');
const journal = ref('regular');
const entries = ref([]);
const cursor = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorCode = ref('');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
let request;
onMounted(() => load());
onUnmounted(() => request?.abort());
function selectJournal(name) {
  if (name === journal.value) return;
  journal.value = name;
  entries.value = [];
  cursor.value = null;
  load();
}
async function load(more = false) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  errorCode.value = '';
  more ? loadingMore.value = true : loading.value = true;
  try {
    const query = new URLSearchParams({ limit: '25' });
    if (more && cursor.value) query.set('cursor', cursor.value);
    const scope = journal.value === 'developer' ? 'technical' : 'admin';
    const payload = await apiRequest(`/${scope}/audit?${query}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    entries.value = more ? [...entries.value, ...collectionItems(payload)] : collectionItems(payload);
    cursor.value = nextCursor(payload);
  } catch (error) {
    if (!controller.signal.aborted) errorCode.value = apiErrorCode(error);
  } finally {
    if (request === controller) { loading.value = false; loadingMore.value = false; }
  }
}
function shortId(id = '') { return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id; }
function actionText(action) {
  const actionKeys = { block_account: 'blockAccount', unblock_account: 'unblockAccount', block_client: 'blockClient', credit_account: 'credit', debit_account: 'debit', change_role: 'changeRole' };
  if (actionKeys[action]) return t(`admin.${actionKeys[action]}`);
  if (action === 'delete_account' || action === 'delete_user') return label(action === 'delete_account' ? 'deleteAccount' : 'deleteUser');
  return label(action, t(`admin.event.${action.replaceAll('.', '_')}`, { fallback: action }));
}
function loadMore() { return load(true); }
</script>

<style scoped>
.journal-switch { display: flex; flex-wrap: wrap; gap: .6rem; margin-block-end: 1rem; }
.audit-event { padding: .6rem 1rem; border-block-end: 1px solid var(--line); }
.audit-summary { cursor: pointer; padding-block: .45rem; }
.audit-summary time { margin-inline-start: .65rem; color: var(--muted); }
.audit-event__detail { margin: .65rem 0; overflow-wrap: anywhere; }
.audit-event__detail dd code { display: block; }
</style>
