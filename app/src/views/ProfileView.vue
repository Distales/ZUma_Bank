<template>
  <section class="page-content page-content--narrow">
    <header class="page-heading"><h1>{{ t('profile.title') }}</h1><p>{{ t('profile.avatarHelp') }}</p></header>
    <InlineAlert :message="error ? t('errors.' + error) : ''" />
    <InlineAlert v-if="saved" :message="t('profile.saved')" tone="success" />
    <form class="panel avatar-form" @submit.prevent="upload">
      <span class="profile-preview" aria-hidden="true">
        <img v-if="photoVisible" :src="avatarUrl" alt="" @error="photoVisible = false" />
        <PhUserCircle v-else :size="60" />
      </span>
      <label class="field"><span>{{ t('profile.avatarFile') }}</span>
        <input ref="picker" type="file" accept="image/jpeg,image/png,image/webp" required @change="resetNotice" />
      </label>
      <button class="button button--primary" type="submit" :disabled="saving">{{ t(saving ? 'common.loading' : 'common.save') }}</button>
    </form>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { PhUserCircle } from '@phosphor-icons/vue';
import { apiRequest, apiErrorCode } from '../api.js';
import InlineAlert from '../components/InlineAlert.vue';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';

const { t } = useI18n();
const picker = ref(null);
const saving = ref(false);
const saved = ref(false);
const error = ref('');
const photoVisible = ref(true);
const avatarUrl = computed(() => '/api/v1/me/avatar?v=' + session.avatarRevision);
watch(avatarUrl, () => { photoVisible.value = true; });

function resetNotice() { error.value = ''; saved.value = false; }

async function prepareAvatar(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('INVALID_AVATAR');
  }
  let image;
  try {
    image = await createImageBitmap(file);
    const side = Math.min(image.width, image.height);
    if (!side || image.width * image.height > 25_000_000) throw new Error('INVALID_AVATAR');
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192);
    const thumbnail = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!thumbnail) throw new Error('INVALID_AVATAR');
    return thumbnail;
  } catch {
    throw new Error('INVALID_AVATAR');
  } finally {
    image?.close();
  }
}

async function upload() {
  if (saving.value) return;
  resetNotice();
  saving.value = true;
  try {
    const image = await prepareAvatar(picker.value.files[0]);
    await apiRequest('/me/avatar', { method: 'PUT', headers: { 'Content-Type': 'image/png' }, rawBody: image });
    session.avatarRevision += 1;
    picker.value.value = '';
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
.profile-preview img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
