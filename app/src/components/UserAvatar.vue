<template>
  <span class="user-avatar" aria-hidden="true">
    <img v-if="src && !failed" :src="src" alt="" loading="lazy" @error="failed = true" />
    <slot v-else>{{ name.slice(0, 1).toUpperCase() || '•' }}</slot>
  </span>
</template>

<script setup>
import { ref, watch } from 'vue';

const props = defineProps({ src: String, name: { type: String, default: '' } });
const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>

<style scoped>
.user-avatar { display: grid; place-items: center; flex: 0 0 40px; width: 40px; height: 40px; overflow: hidden; border-radius: 50%; background: var(--canvas); color: var(--accent); font-weight: 650; }
.user-avatar img { display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
