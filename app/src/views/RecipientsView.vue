<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading page-heading--split"><div><h1>{{ t('recipients.title') }}</h1><p>{{ t('recipients.subtitle') }}</p></div><button v-if="!loadError && !loading && !editing && recipients.length" class="button button--primary" type="button" @click="startAdd">{{ t('recipients.add') }} <PhPlus :size="17" aria-hidden="true" /></button></header>
    <InlineAlert :message="errorMessage" />
    <InlineAlert v-if="notice" :message="notice" tone="success" />
    <form v-if="editing" class="panel recipient-form" @submit.prevent="saveRecipient">
      <label class="field"><span>{{ t('fields.label') }}</span><input v-model.trim="form.label" maxlength="80" required /></label>
      <label class="field"><span>{{ t('fields.phone') }}</span><PhoneField v-model="form.phone" allow-legacy required /></label>
      <div class="form-actions"><button class="button button--quiet" type="button" @click="editing = false">{{ t('common.cancel') }}</button><button class="button button--primary" type="submit" :disabled="saving">{{ saving ? t('common.loading') : t('common.save') }}</button></div>
    </form>
    <div v-if="loading" class="loading-panel">{{ t('common.loading') }}</div>
    <CabinetFetchNotice v-else-if="loadError" :code="loadError" @retry="load" />
    <section v-else-if="recipients.length" class="recipient-list">
      <article v-for="recipient in recipients" :key="recipient.id" class="recipient-card">
        <UserAvatar :src="`/api/v1/recipients/${recipient.id}/avatar`" :name="recipient.label" />
        <div><strong>{{ recipient.label }}</strong><small>{{ recipient.phone }}</small></div>
        <div class="recipient-card__actions"><button class="icon-button" type="button" :aria-label="t('common.edit')" @click="startEdit(recipient)"><PhPencilSimple :size="16" aria-hidden="true" /></button><button class="icon-button icon-button--danger" type="button" :aria-label="t('common.delete')" @click="removeRecipient(recipient)"><PhTrashSimple :size="16" aria-hidden="true" /></button></div>
      </article>
    </section>
    <section v-else-if="!editing" class="empty-state empty-state--compact"><PhAddressBook :size="34" aria-hidden="true" /><h2>{{ t('recipients.emptyTitle') }}</h2><p>{{ t('recipients.emptyText') }}</p><button class="button button--primary" type="button" @click="startAdd">{{ t('recipients.add') }} <PhPlus :size="17" aria-hidden="true" /></button></section>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { apiRequest, collectionItems, apiErrorCode, nextCursor } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatPhoneInput } from '../utils/format.js';
import { PhAddressBook, PhPencilSimple, PhPlus, PhTrashSimple } from '@phosphor-icons/vue';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';
import PhoneField from '../components/PhoneField.vue';
import UserAvatar from '../components/UserAvatar.vue';

const { t } = useI18n();
const recipients = ref([]);
const loading = ref(true);
const saving = ref(false);
const editing = ref(false);
const editId = ref('');
const errorCode = ref('');
const loadError = ref('');
const notice = ref('');
const form = ref({ label: '', phone: '' });
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');

onMounted(load);
async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const items = [];
    let cursor;
    do {
      const params = new URLSearchParams({ limit: '100' });
      if (cursor) params.set('cursor', cursor);
      const page = await apiRequest('/recipients?' + params);
      items.push(...collectionItems(page));
      cursor = nextCursor(page);
    } while (cursor);
    recipients.value = items;
  }
  catch (error) { loadError.value = apiErrorCode(error); }
  finally { loading.value = false; }
}
function startAdd() { form.value = { label: '', phone: '' }; editId.value = ''; editing.value = true; notice.value = ''; }
function startEdit(recipient) { form.value = { label: recipient.label, phone: recipient.phone }; editId.value = recipient.id; editing.value = true; notice.value = ''; }
async function saveRecipient() {
  saving.value = true;
  errorCode.value = '';
  try {
    const payload = { label: form.value.label, phone: formatPhoneInput(form.value.phone, { allowLegacy: true }) };
    const saved = await apiRequest(editId.value ? `/recipients/${encodeURIComponent(editId.value)}` : '/recipients', { method: editId.value ? 'PUT' : 'POST', body: payload });
    if (editId.value) recipients.value = recipients.value.map((item) => item.id === editId.value ? saved : item);
    else recipients.value = [...recipients.value, saved];
    editing.value = false;
    notice.value = t('recipients.saved');
  } catch (error) { errorCode.value = apiErrorCode(error); }
  finally { saving.value = false; }
}
async function removeRecipient(recipient) {
  errorCode.value = '';
  try {
    await apiRequest(`/recipients/${encodeURIComponent(recipient.id)}`, { method: 'DELETE' });
    recipients.value = recipients.value.filter((item) => item.id !== recipient.id);
    notice.value = t('recipients.removed');
  } catch (error) { errorCode.value = apiErrorCode(error); }
}
</script>
