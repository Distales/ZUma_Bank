<template>
  <div class="landing">
    <SiteHeader />
    <main id="main-content">
      <section class="welcome" aria-labelledby="welcome-title">
        <div class="welcome__rail" aria-hidden="true"><PhLeaf :size="33" weight="light" /></div>
        <div class="welcome__copy">
          <p class="welcome__location"><PhMapPin :size="16" weight="regular" />{{ t('landing.location') }}</p>
          <h1 id="welcome-title">{{ t('landing.titleFirst') }}<br /><em>{{ t('landing.titleLast') }}</em></h1>
          <p class="welcome__intro">{{ t('landing.intro') }}</p>
          <div class="welcome__actions">
            <RouterLink :to="session.user ? '/dashboard' : '/login'" class="button button--primary welcome__enter">
              {{ t('landing.signIn') }}<PhArrowRight :size="21" weight="regular" />
            </RouterLink>
            <RouterLink v-if="!session.user" to="/register" class="welcome__register">{{ t('auth.register') }}</RouterLink>
          </div>
        </div>
        <p class="welcome__aside">{{ t('brand.promise') }}</p>
        <a class="welcome__down" href="#services"><PhArrowDown :size="17" />{{ t('landing.featuresTitle') }}</a>
      </section>

      <section id="services" class="services" aria-labelledby="services-title">
        <div class="services__inner">
          <div class="services__heading">
            <h2 id="services-title">{{ t('landing.featuresTitle') }}</h2>
            <p>{{ t('landing.disclaimer') }}</p>
          </div>
          <div class="service-list">
            <details v-for="item in services" :key="item.name" class="service" name="bank-services" :open="item.name === 'accounts'">
              <summary>
                <component :is="item.icon" :size="25" weight="light" />
                <span>{{ t(item.title) }}</span>
                <PhCaretDown class="service__caret" :size="17" />
              </summary>
              <div class="service__body"><p>{{ t(item.description) }}</p>
                <RouterLink :to="item.to">{{ t(item.action) }}<PhArrowUpRight :size="14" /></RouterLink>
              </div>
            </details>
          </div>
          <div class="rates" :aria-busy="ratesLoading" aria-live="polite">
            <div class="rates__label"><PhCurrencyCircleDollar :size="23" weight="light" /><strong>{{ t('landing.rateTitle') }}</strong></div>
            <div v-if="rates.length" class="rates__values"><span v-for="rate in rates.slice(0,3)" :key="rate.currency">
              {{ rate.currency }} <b>{{ rate.rateKzt }} ₸</b><small v-if="rate.units > 1"> / {{ rate.units }}</small></span>
            </div>
            <span v-else>{{ t(ratesLoading ? 'landing.ratesLoading' : 'landing.ratesUnavailable') }}</span>
            <small v-if="rates.length && (rateSource || rateDate)">{{ [rateSource, rateDate && formatRateDate(rateDate)].filter(Boolean).join(' · ') }}</small>
          </div>
        </div>
      </section>
    </main>
    <footer class="landing-footer">
      <span><PhLeaf :size="18" weight="light" /> {{ t('brand.school') }}</span>
      <nav :aria-label="t('brand.school')">
        <a href="/team.html">{{ t('landing.teamPage') }}</a>
        <a href="/learning/goals.html">{{ t('landing.learningWidget') }}</a>
        <a href="/learning/validators.html">{{ t('landing.validationDemo') }}</a>
        <a href="/learning/access.html">JWT</a>
      </nav>
    </footer>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { PhArrowDown, PhArrowRight, PhArrowUpRight, PhArrowsLeftRight, PhCaretDown, PhClockCounterClockwise, PhCurrencyCircleDollar, PhLeaf, PhMapPin, PhWallet } from '@phosphor-icons/vue';
import SiteHeader from '../components/SiteHeader.vue';
import { session } from '../state/session.js';
import { apiRequest, collectionItems } from '../api.js';
import { useI18n } from '../i18n/index.js';
import '../styles/landing.css';

const { t, locale } = useI18n();
const services = [
  { name: 'accounts', title: 'dashboard.accounts', description: 'landing.accountsDetail', icon: PhWallet, to: '/dashboard', action: 'dashboard.openAccount' },
  { name: 'transfer', title: 'landing.transfers', description: 'landing.transfersDetail', icon: PhArrowsLeftRight, to: '/transfer', action: 'dashboard.quickTransfer' },
  { name: 'history', title: 'activity.title', description: 'landing.historyDetail', icon: PhClockCounterClockwise, to: '/activity', action: 'dashboard.viewHistory' },
];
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
