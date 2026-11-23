<template>
  <div class="dune-backdrop" aria-hidden="true">
    <div class="dune-backdrop__art" :class="`dune-backdrop__art--${theme}`" />
    <span class="dune-backdrop__orb" :class="`dune-backdrop__orb--${theme}`" />
    <div class="dune-backdrop__wash" />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { preferences } from '../state/preferences.js';

const theme = computed(() => preferences.theme);
</script>
