<template>
  <div class="public-page landing-page">
    <SiteHeader />
    <main id="main-content">
      <section class="landing-hero">
        <div class="landing-hero__copy">
          <p class="eyebrow"><span class="eyebrow-dot" />{{ t('landing.eyebrow') }}</p>
          <h1>{{ t('landing.title') }}</h1>
          <p class="landing-hero__description">{{ t('landing.description') }}</p>
          <div class="landing-hero__actions">
            <RouterLink to="/register" class="button button--primary">{{ t('landing.openAccount') }} <span aria-hidden="true">→</span></RouterLink>
            <RouterLink to="/login" class="button button--quiet">{{ t('landing.signIn') }}</RouterLink>
          </div>
          <p class="landing-hero__disclaimer">{{ t('landing.disclaimer') }}</p>
        </div>
        <div class="landing-hero__visual" aria-hidden="true">
          <div class="hero-orbit"><span class="hero-orbit__dot" /></div>
          <div class="hero-sand hero-sand--back" />
          <div class="hero-sand hero-sand--front" />
          <div class="hero-palace"><span /><span /><span /><i /><i /><i /></div>
          <p>{{ t('brand.promise') }}</p>
        </div>
      </section>

      <section class="landing-info" aria-labelledby="features-title">
        <div class="landing-info__heading"><p class="eyebrow">ZUma Bank</p><h2 id="features-title">{{ t('landing.featuresTitle') }}</h2></div>
        <div class="feature-grid">
          <article class="feature-card"><span class="feature-card__icon">◉</span><h3>{{ t('landing.featureAccount') }}</h3><p>{{ t('dashboard.subtitle') }}</p></article>
          <article class="feature-card"><span class="feature-card__icon">↗</span><h3>{{ t('landing.featureTransfer') }}</h3><p>{{ t('transfer.subtitle') }}</p></article>
          <article class="feature-card"><span class="feature-card__icon">◷</span><h3>{{ t('landing.featureHistory') }}</h3><p>{{ t('activity.subtitle') }}</p></article>
        </div>
        <div class="rate-strip" aria-live="polite" :aria-busy="ratesLoading">
          <div><strong>{{ t('landing.rateTitle') }}</strong><small>{{ rateSource || t('landing.rateSource') }}</small></div>
          <div v-if="rates.length" class="rate-strip__items">
            <span v-for="rate in rates.slice(0, 3)" :key="rate.currency"><b>{{ rate.currency }}</b> {{ rate.rateKzt }} ₸<small v-if="rate.units > 1"> / {{ rate.units }}</small></span>
          </div>
          <span v-else class="rate-strip__fallback">{{ t(ratesLoading ? 'landing.ratesLoading' : 'landing.ratesUnavailable') }}</span>
          <small v-if="rateDate" class="rate-strip__date">{{ t('landing.ratesAsOf', { date: formatRateDate(rateDate) }) }}</small>
        </div>
      </section>
    </main>
    <footer class="landing-footer"><span class="school-mark__leaf" aria-hidden="true">◒</span><span>{{ t('brand.school') }}</span><a href="/team.html">{{ t('landing.teamPage') }}</a><a href="/learning/goals.html">{{ t('landing.learningWidget') }}</a><a href="/learning/validators.html">{{ t('landing.validationDemo') }}</a></footer>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import SiteHeader from '../components/SiteHeader.vue';
import { apiRequest, collectionItems } from '../api.js';
import { useI18n } from '../i18n/index.js';

const { t, locale } = useI18n();
const rates = ref([]);
const rateDate = ref('');
const rateSource = ref('');
const ratesLoading = ref(true);

onMounted(async () => {
  try {
    const payload = await apiRequest('/rates');
    rates.value = Array.isArray(payload?.rates) ? payload.rates : collectionItems(payload);
    rateDate.value = payload?.date || '';
    rateSource.value = payload?.source || '';
  } catch {
    rates.value = [];
  } finally {
    ratesLoading.value = false;
  }
});

function formatRateDate(value) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }).format(date);
}
</script>
