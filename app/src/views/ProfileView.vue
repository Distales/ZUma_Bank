<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('profile.title') }}</h1><p>{{ t('profile.avatarHelp') }}</p></header>
    <InlineAlert :message="error ? t('errors.' + error) : ''" />
    <InlineAlert v-if="saved" :message="t('profile.saved')" tone="success" />
    <form class="panel avatar-form" @submit.prevent="upload">
      <span class="profile-preview" aria-hidden="true">
        <canvas v-show="image" ref="preview" width="192" height="192" />
        <img v-if="!image && photoVisible" :src="avatarUrl" alt="" @error="photoVisible = false" />
        <PhUserCircle v-else-if="!image" :size="60" />
      </span>
      <label class="field"><span>{{ t('profile.avatarFile') }}</span>
        <input ref="picker" type="file" accept="image/jpeg,image/png,image/webp" :disabled="saving" @change="chooseFile" />
      </label>
      <fieldset v-if="image" class="avatar-controls" :disabled="saving">
        <legend>{{ t('profile.crop') }}</legend>
        <label class="field"><span>{{ t('profile.zoom') }}</span><input v-model.number="zoom" type="range" min="1" max="3" step="0.01" /></label>
        <label class="field"><span>{{ t('profile.horizontal') }}</span><input v-model.number="horizontal" type="range" min="0" max="1" step="0.01" /></label>
        <label class="field"><span>{{ t('profile.vertical') }}</span><input v-model.number="vertical" type="range" min="0" max="1" step="0.01" /></label>
      </fieldset>
      <div class="form-actions">
        <button v-if="image" class="button button--quiet" type="button" :disabled="saving" @click="discardPreview">{{ t('common.cancel') }}</button>
        <button class="button button--primary" type="submit" :disabled="saving || !image">{{ t(saving ? 'common.loading' : 'common.save') }}</button>
      </div>
    </form>
  </section>
</template>

<script setup>
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { PhUserCircle } from '@phosphor-icons/vue';
import { apiRequest, apiErrorCode } from '../api.js';
import InlineAlert from '../components/InlineAlert.vue';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';

const { t } = useI18n();
const picker = ref(null);
const preview = ref(null);
const image = shallowRef(null);
const zoom = ref(1);
const horizontal = ref(0.5);
const vertical = ref(0.5);
let selection = 0;
const saving = ref(false);
const saved = ref(false);
const error = ref('');
const photoVisible = ref(true);
const avatarUrl = computed(() => '/api/v1/me/avatar?v=' + session.avatarRevision);
watch(avatarUrl, () => { photoVisible.value = true; });

function discardPreview() {
  clearPreview();
  if (picker.value) picker.value.value = '';
}

function clearPreview() {
  selection += 1;
  image.value?.close();
  image.value = null;
}

async function chooseFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  clearPreview();
  const current = selection;
  error.value = '';
  saved.value = false;
  let bitmap;
  try {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error();
    bitmap = await createImageBitmap(file);
    if (current !== selection) return;
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 25_000_000) throw new Error();
    zoom.value = 1;
    horizontal.value = 0.5;
    vertical.value = 0.5;
    image.value = bitmap;
  } catch {
    if (current === selection) {
      discardPreview();
      error.value = 'INVALID_AVATAR';
    }
  } finally {
    if (bitmap !== image.value) bitmap?.close();
  }
}

watch([image, zoom, horizontal, vertical], () => {
  if (!image.value || !preview.value) return;
  const bitmap = image.value;
  const side = Math.min(bitmap.width, bitmap.height) / zoom.value;
  const context = preview.value.getContext('2d');
  context.clearRect(0, 0, 192, 192);
  context.drawImage(bitmap, (bitmap.width - side) * horizontal.value, (bitmap.height - side) * vertical.value, side, side, 0, 0, 192, 192);
}, { flush: 'post' });
onUnmounted(discardPreview);

async function upload() {
  if (saving.value || !image.value) return;
  error.value = '';
  saved.value = false;
  saving.value = true;
  try {
    const thumbnail = await new Promise(resolve => preview.value.toBlob(resolve, 'image/png'));
    if (!thumbnail) throw new Error('INVALID_AVATAR');
    await apiRequest('/me/avatar', { method: 'PUT', headers: { 'Content-Type': 'image/png' }, rawBody: thumbnail });
    session.avatarRevision += 1;
    discardPreview();
    saved.value = true;
  } catch (failure) {
    error.value = apiErrorCode(failure);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.avatar-form { display: grid; justify-items: start; gap: 1rem; }
.avatar-form .field { min-width: 0; max-width: 100%; }
.profile-preview { width: 96px; height: 96px; display: grid; place-items: center; border: 1px solid var(--line); border-radius: 50%; overflow: hidden; color: var(--accent); }
.profile-preview :is(img, canvas) { display: block; width: 100%; height: 100%; object-fit: cover; }
.avatar-controls { display: grid; gap: .7rem; width: min(100%, 22rem); margin: 0; padding: .8rem; border: 1px solid var(--line); border-radius: .75rem; }
.avatar-controls input[type='range'] { min-height: 2rem; padding: 0; }
</style>
