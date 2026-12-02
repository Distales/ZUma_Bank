<template>
  <section class="page-content">
    <header class="page-heading"><h1>{{ t('admin.auditTitle') }}</h1><p>{{ t('admin.auditText') }}</p></header>
    <InlineAlert v-if="entries.length" :message="errorMessage" />
    <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="errorCode && !entries.length" :code="errorCode" @retry="load()" />
    <section v-else-if="entries.length" class="panel audit-list">
      <article v-for="entry in entries" :key="entry.id" class="audit-row"><span class="audit-row__mark"><PhNotebook :size="19" aria-hidden="true" /></span><div><strong>{{ actionText(entry.action) }}</strong><small>{{ t('admin.actor') }}: {{ shortId(entry.actorId) }} · {{ t('admin.target') }}: {{ shortId(entry.targetId) }}</small></div><time>{{ formatDate(entry.createdAt, locale) }}</time></article>
      <button v-if="cursor" class="button button--quiet load-more" type="button" :disabled="loadingMore" @click="loadMore">{{ t('activity.loadMore') }}</button>
    </section>
    <section v-else class="empty-state empty-state--compact"><PhNotebook :size="34" aria-hidden="true" /><h2>{{ t('admin.noAudit') }}</h2><p>{{ t('admin.auditText') }}</p></section>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { apiRequest, collectionItems, nextCursor, apiErrorCode } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatDate } from '../utils/format.js';
import { PhNotebook } from '@phosphor-icons/vue';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';

const { t, locale } = useI18n();
const entries = ref([]);
const cursor = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorCode = ref('');
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
onMounted(() => load());
async function load(more = false) {
  errorCode.value = '';
  more ? loadingMore.value = true : loading.value = true;
  try {
    const query = new URLSearchParams({ limit: '25' });
    if (more && cursor.value) query.set('cursor', cursor.value);
    const payload = await apiRequest(`/admin/audit?${query}`);
    entries.value = more ? [...entries.value, ...collectionItems(payload)] : collectionItems(payload);
    cursor.value = nextCursor(payload);
  } catch (error) { errorCode.value = apiErrorCode(error); }
  finally { loading.value = false; loadingMore.value = false; }
}
function shortId(id = '') { return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id; }
function actionText(action) { return t(`admin.event.${action}`, { fallback: action }); }
function loadMore() { return load(true); }
</script>
