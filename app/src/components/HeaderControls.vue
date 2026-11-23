<template>
  <div class="header-controls">
    <label class="locale-picker">
      <span class="sr-only">{{ t('common.language') }}</span>
      <select :value="locale" :aria-label="t('common.language')" @change="setLocale($event.target.value)">
        <option value="ru">РУС</option>
        <option value="kk">ҚАЗ</option>
        <option value="en">ENG</option>
      </select>
    </label>
    <span class="header-controls__divider" aria-hidden="true" />
    <button
      class="theme-switch"
      type="button"
      :aria-label="theme === 'dark' ? t('common.lightTheme') : t('common.darkTheme')"
      :aria-pressed="theme === 'dark'"
      @click="setTheme(theme === 'dark' ? 'light' : 'dark')"
    >
      <span class="theme-switch__sun" aria-hidden="true">☼</span>
      <span class="theme-switch__track" aria-hidden="true"><span class="theme-switch__thumb">{{ theme === 'dark' ? '☾' : '●' }}</span></span>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { preferences, setTheme, setLocale } from '../state/preferences.js';
import { useI18n } from '../i18n/index.js';

const { locale, t } = useI18n();
const theme = computed(() => preferences.theme);
</script>
