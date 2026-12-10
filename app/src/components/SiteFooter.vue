<template>
  <footer class="site-footer">
    <span><PhLeaf :size="18" weight="light" aria-hidden="true" />{{ t('brand.school') }}</span>
    <nav :aria-label="t('brand.school')">
      <a href="/team.html">{{ t('landing.teamPage') }}</a>
      <a href="/learning/validators.html">{{ t('landing.validationDemo') }}</a>
      <a href="/learning/access.html">JWT</a>
    </nav>
  </footer>
</template>

<script setup>
import { PhLeaf } from '@phosphor-icons/vue';
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
</script>

<style scoped>
.site-footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px 36px; margin-block-start: auto; min-height: var(--site-footer-height); padding: 20px max(var(--edge), calc((100vw - 1160px) / 2)); border-top: 1px solid var(--line); background: var(--surface); color: var(--muted); font-size: .8rem; }
.site-footer nav, .site-footer span { display: flex; align-items: center; gap: .55rem; }
.site-footer nav { flex-wrap: wrap; gap: .75rem 1.3rem; }
.site-footer a { text-decoration-color: transparent; }
.site-footer a:hover, .site-footer a:focus-visible { text-decoration-color: currentColor; }
</style>
