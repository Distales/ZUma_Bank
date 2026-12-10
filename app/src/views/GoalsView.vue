<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('goals.title') }}</h1><p>{{ t('goals.subtitle') }}</p></header>
    <InlineAlert :message="error ? t('errors.' + error) : ''" />
    <CabinetFetchNotice v-if="loadError" :code="loadError" @retry="load" />
    <section v-else class="panel goals-panel" :aria-busy="busy || loading">
      <form class="goal-form" @submit.prevent="addGoal">
        <label class="field"><span>{{ t('goals.name') }}</span><input ref="goalInput" v-model.trim="title" maxlength="120" required /></label>
        <button type="submit" class="button button--primary" :disabled="busy || loading">{{ t('goals.add') }}</button>
      </form>
      <p v-if="loading" role="status">{{ t('common.loading') }}</p>
      <p v-else-if="!items.length">{{ t('goals.empty') }}</p>
      <ul v-show="items.length" ref="goalList" class="goals-list"></ul>
    </section>

  </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import { apiErrorCode, apiRequest } from '../api.js';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';
import { mountGoalsList } from '../features/goals-widget.js';
import { useI18n } from '../i18n/index.js';

const { t } = useI18n();
const title = ref('');
const items = ref([]);
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const loadError = ref('');
const goalList = ref(null);
const goalInput = ref(null);
let widget;

watchEffect(() => {
  if (!goalList.value) { widget?.destroy(); widget = null; return; }
  widget ??= mountGoalsList(goalList.value, { onComplete: completeGoal, onRemove: removeGoal });
  widget.render(items.value, busy.value, t('common.delete'));
}, { flush: 'post' });
onMounted(load);
onBeforeUnmount(() => widget?.destroy());

async function load() {
  loading.value = true;
  loadError.value = '';
  try { items.value = (await apiRequest('/goals')).items; }
  catch (failure) { loadError.value = apiErrorCode(failure); }
  finally { loading.value = false; }
}

async function changeGoal(action) {
  if (busy.value || loading.value) return;
  busy.value = true;
  error.value = '';
  try { await action(); }
  catch (failure) { error.value = apiErrorCode(failure); }
  finally { busy.value = false; }
}

function addGoal() {
  if (!title.value) return;
  return changeGoal(async () => {
    const goal = await apiRequest('/goals', { method: 'POST', body: { title: title.value } });
    items.value = [...items.value, goal];
    title.value = '';
    goalInput.value?.focus();
  });
}

function completeGoal(id, completed) {
  return changeGoal(async () => {
    const goal = await apiRequest('/goals/' + id, { method: 'PATCH', body: { completed } });
    items.value = items.value.map(item => item.id === id ? goal : item);
  });
}

function removeGoal(id) {
  return changeGoal(async () => {
    await apiRequest('/goals/' + id, { method: 'DELETE' });
    items.value = items.value.filter(item => item.id !== id);
    goalInput.value?.focus();
  });
}
</script>

<style scoped>
.goals-panel, .goals-list { display: grid; gap: .75rem; }
.goal-form { display: flex; align-items: end; flex-wrap: wrap; gap: .75rem; }
.goal-form label { flex: 1 1 14rem; }
.goals-list { padding: 0; margin: 0; list-style: none; }
.goals-list :deep(li) { display: flex; justify-content: space-between; align-items: center; gap: .8rem; padding-block-start: .65rem; border-top: 1px solid var(--line); }
.goals-list :deep(label) { display: flex; align-items: center; gap: .65rem; overflow-wrap: anywhere; }
.goals-list :deep(input:checked + span) { color: var(--muted); text-decoration: line-through; }

</style>
