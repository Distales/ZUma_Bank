<template>
  <div ref="container" class="notification-center" @keydown.esc="closeAndFocus">
    <button ref="trigger" class="notification-center__trigger" type="button" :aria-label="unreadCount ? t('notifications.unread', { count: badgeCount }) : t('notifications.open')" :aria-expanded="open" :aria-controls="open ? 'notification-panel' : undefined" @click="togglePanel">
      <PhBell :size="20" aria-hidden="true" />
      <span v-if="unreadCount" class="notification-center__count" aria-hidden="true">{{ badgeCount }}</span>
    </button>
    <section v-if="open" id="notification-panel" class="notification-panel" :aria-label="t('notifications.title')">
      <header>
        <h2>{{ t('notifications.title') }}</h2>
        <button type="button" :aria-label="t('common.close')" @click="closeAndFocus"><PhX :size="17" aria-hidden="true" /></button>
      </header>
      <p v-if="errorCode || readErrorCode" role="status">{{ t('errors.' + (errorCode || readErrorCode)) }}</p>
      <p v-else-if="!items.length">{{ t('notifications.empty') }}</p>
      <ul v-if="items.length">
        <li v-for="item in items" :key="item.id"><PhArrowDownLeft :size="19" aria-hidden="true" />
          <div class="notification-panel__event">
            <strong>{{ t('notifications.' + item.type, { fallback: t('notifications.update') }) }}</strong>
            <span v-if="item.senderName" class="notification-panel__sender">{{ t('notifications.sentBy', { name: item.senderName }) }}</span>
            <time :datetime="item.createdAt">{{ formatDate(item.createdAt, locale) }}</time>
          </div>
          <strong class="notification-panel__amount">{{ formatKzt(item.amountMinor, locale) }}</strong>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { PhArrowDownLeft, PhBell, PhX } from '@phosphor-icons/vue';
import { apiRequest, apiErrorCode, nextCursor } from '../api.js';
import { useI18n } from '../i18n/index.js';
import { formatDate, formatKzt } from '../utils/format.js';

const { t, locale } = useI18n();
const container = ref(null);
const trigger = ref(null);
const open = ref(false);
const items = ref([]);
const errorCode = ref('');
const readErrorCode = ref('');
const readThrough = ref(0n);
const latestCursor = ref(0n);
const unreadCount = computed(() => latestCursor.value > readThrough.value ? latestCursor.value - readThrough.value : 0n);
const badgeCount = computed(() => unreadCount.value > 99n ? '99+' : unreadCount.value.toString());
let cursor = null;
let controller;
let markingRead = false;

function togglePanel() {
  open.value = !open.value;
  if (open.value) markVisibleNotifications();
}

function closeAndFocus() {
  open.value = false;
  trigger.value?.focus();
}
function dismissOutside(event) {
  if (container.value && !container.value.contains(event.target)) open.value = false;
}
onMounted(() => {
  controller = new AbortController();
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  pollNotifications();
});
onUnmounted(() => {
  document.removeEventListener('pointerdown', dismissOutside);
  document.removeEventListener('focusin', dismissOutside);
  controller?.abort();
});

async function pollNotifications() {
  const signal = controller.signal;
  while (!signal.aborted) {
    try {
      const query = new URLSearchParams({ waitSeconds: '20' });
      if (cursor) query.set('cursor', cursor);
      if (cursor) query.set('readThrough', readThrough.value.toString());
      const payload = await apiRequest(`/notifications?${query}`, { signal });
      errorCode.value = '';
      const incoming = Array.isArray(payload?.items) ? payload.items : [];
      const known = new Set(items.value.map(item => item.id));
      items.value = [...incoming.filter(item => !known.has(item.id)), ...items.value].slice(0, 30);
      cursor = nextCursor(payload) || cursor;
      updateReadThrough(payload.readThrough);
      latestCursor.value = BigInt(payload.latestCursor);
      if (open.value) markVisibleNotifications();
    } catch (error) {
      if (signal.aborted) break;
      errorCode.value = apiErrorCode(error);
      if ([401, 403, 404, 501].includes(error.status)) break;
      await retryDelay(signal);
    }
  }
}

function updateReadThrough(value) {
  const position = BigInt(value);
  if (position > readThrough.value) readThrough.value = position;
  if (cursor && readThrough.value >= BigInt(cursor)) readErrorCode.value = '';
}

async function markVisibleNotifications() {
  if (markingRead) return;
  const signal = controller.signal;
  markingRead = true;
  try {
    while (!signal.aborted && open.value && cursor && BigInt(cursor) > readThrough.value) {
      // A transfer committed after this page was displayed remains unread until it arrives.
      const result = await apiRequest('/notifications/read', { method: 'POST', body: { throughCursor: cursor }, signal });
      updateReadThrough(result.readThrough);
    }
  } catch (error) {
    if (!signal.aborted) readErrorCode.value = apiErrorCode(error);
  } finally {
    markingRead = false;
  }
}

function retryDelay(signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    const timer = setTimeout(finish, 5000);
    signal.addEventListener('abort', finish, { once: true });
  });
}
</script>

<style scoped>
.notification-center { position: relative; }
.notification-center__trigger, .notification-panel button { width: 42px; height: 42px; display: grid; place-items: center; color: var(--ink); background: transparent; border: 1px solid var(--line); border-radius: 50%; cursor: pointer; }
.notification-center__trigger:hover, .notification-panel button:hover { background: color-mix(in srgb, var(--canvas) 85%, var(--accent)); }
.notification-center__count { position: absolute; inset: -3px -5px auto auto; border-radius: 99px; background: var(--button-bg); color: var(--button-ink); padding: 2px 5px; font-size: .65rem; }
.notification-panel { position: absolute; z-index: 30; inset: calc(100% + .8rem) 0 auto auto; width: min(21rem, calc(100vw - 2rem)); background: var(--canvas); color: var(--ink); border: 1px solid var(--line); box-shadow: 0 16px 44px #17201724; border-radius: 1rem; padding: 1.25rem; }
.notification-panel header, .notification-panel li { display: flex; align-items: center; gap: .8rem; }
.notification-panel header { justify-content: space-between; }
.notification-panel h2 { margin: 0; font-size: 1.15rem; font-weight: 580; letter-spacing: -.025em; }
.notification-panel button { width: 32px; height: 32px; }
.notification-panel p, .notification-panel time { color: var(--muted); font-size: .86rem; line-height: 1.5; }
.notification-panel p { margin: 1rem 0 .15rem; }
.notification-panel ul { max-height: 50vh; overflow: auto; list-style: none; margin: 1rem 0 0; padding: 0; }
.notification-panel li { padding: .75rem 0; border-top: 1px solid var(--line); }
.notification-panel strong, .notification-panel time { display: block; }
.notification-panel li { align-items: start; }
.notification-panel li > svg { flex: none; margin-top: .15rem; }
.notification-panel__event { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.notification-panel__sender { display: block; font-size: .85rem; margin-block: .15rem; }
.notification-panel__amount { color: var(--cabinet-good); text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 650px) {
  .notification-panel { position: fixed; inset: auto 1rem auto auto; margin-top: .75rem; }
  .notification-center__trigger { width: 36px; height: 36px; }
}
</style>
