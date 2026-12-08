<template>
  <div class="entry-field">
    <div class="entry-field__caption">
      <label :for="id">{{ label }}</label>
      <slot name="action" />
    </div>
    <div class="entry-password">
      <input
        :id="id"
        v-model="value"
        :name="id"
        :type="visible ? 'text' : 'password'"
        :autocomplete="autocomplete"
        :placeholder="placeholder"
        :aria-describedby="describedBy || undefined"
        required
      />
      <button
        type="button"
        class="entry-password__eye"
        :aria-label="visible ? copy.hide : copy.show"
        :aria-controls="id"
        @click="visible = !visible"
      >
        <component :is="visible ? PhEyeSlash : PhEye" :size="20" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { PhEye, PhEyeSlash } from '@phosphor-icons/vue';
import { useI18n } from '../i18n/index.js';
import { authCopy } from '../i18n/auth-copy.js';

defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  autocomplete: { type: String, default: 'new-password' },
  placeholder: { type: String, default: '' },
  describedBy: { type: String, default: '' },
});
const value = defineModel({ type: String, required: true });
const visible = ref(false);
const { locale } = useI18n();
const copy = computed(() => authCopy[locale.value] || authCopy.ru);
</script>
