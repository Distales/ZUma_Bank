<template>
  <div class="notification-center">
    <button
      class="notification-center__trigger"
      type="button"
      :aria-label="t('notifications.open')"
      :aria-expanded="open"
      aria-controls="notification-panel"
      @click="open = !open"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg>
      <span v-if="items.length" class="notification-center__count">{{ items.length > 99 ? '99+' : items.length }}</span>
    </button>
    <section v-if="open" id="notification-panel" class="notification-panel" :aria-label="t('notifications.title')">
      <header class="notification-panel__header">
        <h2>{{ t('notifications.title') }}</h2>
        <button class="notification-panel__close" type="button" :aria-label="t('common.close')" @click="open = false">×</button>
      </header>
      <p v-if="!items.length" class="notification-panel__empty">{{ t('notifications.empty') }}</p>
      <ul v-else class="notification-panel__list">
        <li v-for="item in items" :key="item.id" class="notification-panel__item">
          <span class="notification-panel__icon" aria-hidden="true">↙</span>
          <div>
            <strong>{{ t(`notifications.${item.type}`, { fallback: t('notifications.update') }) }}</strong>
            <small>{{ formatDate(item.createdAt) }}</small>
          </div>
        </li>
      </ul>
      <p class="notification-panel__footnote">{{ t('notifications.liveHint') }}</p>
    </section>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { apiRequest, nextCursor } from '../api.js';
import { useI18n } from '../i18n/index.js';

const { t, locale } = useI18n();
const open = ref(false);
const items = ref([]);
let stopped = false;
let cursor = null;
let controller;

onMounted(() => {
  stopped = false;
  controller = new AbortController();
  pollNotifications();
});

onUnmounted(() => {
  stopped = true;
  controller?.abort();
});

async function pollNotifications() {
  while (!stopped) {
    try {
      const query = new URLSearchParams({ waitSeconds: '20' });
      if (cursor) query.set('cursor', cursor);
      const payload = await apiRequest(`/notifications?${query}`, { signal: controller.signal });
      const incoming = Array.isArray(payload?.items) ? payload.items : [];
      if (incoming.length) {
        const known = new Set(items.value.map((item) => item.id));
        items.value = [...incoming.filter((item) => !known.has(item.id)), ...items.value].slice(0, 30);
      }
      cursor = nextCursor(payload);
    } catch (error) {
      if (error?.name === 'AbortError' || stopped) break;
      if (error?.status === 401 || error?.status === 403) break;
      await pause(5000);
    }
  }
}

function pause(ms) {
  return new Promise((resolve) => {
    if (stopped) return resolve();
    const signal = controller.signal;
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
</script>
