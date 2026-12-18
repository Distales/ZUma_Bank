<template>
  <section class="panel technical-panel" aria-labelledby="technical-users-title" :aria-busy="loading">
    <div class="section-heading">
      <h2 id="technical-users-title">{{ t('technical.usersTitle') }}</h2>
      <button class="button button--quiet" type="button" :disabled="loading" @click="loadUsers()">
        <PhArrowClockwise :size="17" aria-hidden="true" />
        {{ t('technical.refreshUsers') }}
      </button>
    </div>

    <InlineAlert :message="errorMessage" />
    <ul v-if="users.length" class="technical-users">
      <li v-for="user in users" :key="user.id" class="technical-users__row" @contextmenu="openContext($event, user)">
        <div class="technical-users__identity">
          <strong>{{ user.username }}</strong>
          <small>ID · <code>{{ user.id }}</code></small>
        </div>
        <div class="technical-users__access">
          <span>{{ t('status.' + user.role) }}</span>
          <span class="pill" :class="user.blocked ? 'pill--rejected' : 'pill--executed'">
            {{ t(user.blocked ? 'technical.userBlocked' : 'technical.userActive') }}
          </span>
          <button v-if="user.role !== 'superadmin'" class="button button--quiet" type="button" aria-haspopup="dialog" @click="emit('select', user)">
            {{ t('technical.runAction') }}
          </button>
        </div>
      </li>
    </ul>
    <p v-else-if="!loading && !errorMessage" class="empty-copy">{{ t('technical.noUsers') }}</p>
    <p v-if="loading" class="empty-copy" role="status">{{ t('common.loading') }}</p>
    <button v-if="cursor" class="button button--quiet load-more" type="button" :disabled="loading" @click="loadUsers(cursor)">
      {{ t('activity.loadMore') }}
    </button>
  </section>
</template>

<script setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import { PhArrowClockwise } from '@phosphor-icons/vue';
import { apiErrorCode, apiRequest } from '../api.js';
import { useI18n } from '../i18n/index.js';
import InlineAlert from './InlineAlert.vue';

const props = defineProps({ revision: { type: Number, default: 0 } });
const emit = defineEmits(['select']);
const { t } = useI18n();
const users = ref([]);
const cursor = ref(null);
const loading = ref(false);
const errorCode = ref('');
const errorMessage = computed(() => errorCode.value ? t('errors.' + errorCode.value) : '');
let request;

function openContext(event, user) {
  if (user.role === 'superadmin') return;
  event.preventDefault();
  emit('select', user);
}

async function loadUsers(after = null) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  loading.value = true;
  errorCode.value = '';

  try {
    const query = new URLSearchParams({ limit: '25' });
    if (after) query.set('cursor', after);
    const page = await apiRequest('/technical/users?' + query, { signal: controller.signal });
    if (controller.signal.aborted) return;
    users.value = after ? [...users.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
  } catch (error) {
    if (!controller.signal.aborted) errorCode.value = apiErrorCode(error);
  } finally {
    if (request === controller) {
      request = undefined;
      loading.value = false;
    }
  }
}

watch(() => props.revision, () => loadUsers(), { immediate: true });
onUnmounted(() => request?.abort());
</script>

<style scoped>
.technical-users { margin: 0; padding: 0; list-style: none; }
.technical-users__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  padding-block: .7rem;
  border-top: 1px solid var(--line);
}
.technical-users__identity { min-width: 0; display: grid; gap: .22rem; overflow-wrap: anywhere; }
.technical-users__identity small, .technical-users__access { color: var(--muted); font-size: .82rem; }
.technical-users__access { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .65rem; }
</style>
