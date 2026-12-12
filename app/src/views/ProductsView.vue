<template>
  <div class="products-page">
    <header class="page-heading">
      <h1>{{ p('title') }}</h1>
      <p>{{ p('education') }}</p>
    </header>
    <CabinetFetchNotice v-if="catalogError" :code="catalogError" @retry="loadCatalog" />
    <div v-else-if="!product" class="loading-panel" role="status">{{ t('common.loading') }}</div>
    <template v-else>
      <div class="products-selector" role="group" :aria-label="p('productSelection')">
        <button
          v-for="entry in catalog" :key="entry.kind" type="button" class="product-choice"
          :aria-pressed="kind === entry.kind" :disabled="busy" @click="kind = entry.kind"
        >
          <component :is="icons[entry.kind]" :size="24" aria-hidden="true" />
          <span>{{ p(entry.kind) }}</span>
        </button>
      </div>
      <div class="products-workspace">
        <section class="panel" aria-labelledby="product-calculator">
          <h2 id="product-calculator">{{ p('calculator') }}</h2>
          <dl class="product-rates">
            <div>
              <dt>{{ p('nominal') }}</dt><dd>{{ nominalRate }}</dd>
            </div>
            <div>
              <dt>{{ p('effective') }}</dt><dd>{{ effectiveRate }}</dd>
            </div>
          </dl>
          <p class="section-note product-source">
            <a :href="product.source.url" target="_blank" rel="noopener noreferrer">{{ p('source', {
              bank: product.source.bank, product: product.source.product, date: productDay(product.source.checkedOn, locale),
            }) }}</a>
          </p>
          <form @submit.prevent="calculate">
            <fieldset class="product-fields" :disabled="busy">
              <label class="field">
                <span>{{ p(amountLabels[kind]) }}</span>
                <MoneyField v-model="fields.amount" maxlength="24" required />
                <small>{{ p('terms', { min: money(product.minAmountMinor), max: money(product.maxAmountMinor) }) }}</small>
              </label>
              <label v-if="kind === 'mortgage'" class="field">
                <span>{{ p('downPayment') }}</span>
                <MoneyField v-model="fields.downPayment" maxlength="24" required />
                <small>{{ p('downPaymentHelp', { rate: productRate(product.minDownPaymentBps, locale), min: money(product.minPrincipalMinor) }) }}</small>
              </label>
              <label class="field">
                <span>{{ p('term') }}</span>
                <select v-if="kind === 'deposit'" v-model.number="fields.termMonths">
                  <option v-for="entry in product.rates" :key="entry.termMonths" :value="entry.termMonths">
                    {{ p('months', { count: entry.termMonths }) }}
                  </option>
                </select>
                <input v-else v-model.number="fields.termMonths" type="number" :min="product.minTermMonths" :max="product.maxTermMonths" required />
              </label>
              <label v-if="product.repaymentMethods" class="field">
                <span>{{ p('method') }}</span>
                <select v-model="fields.repaymentMethod">
                  <option v-for="method in product.repaymentMethods" :key="method" :value="method">{{ p(method) }}</option>
                </select>
              </label>
              <button class="button button--primary" type="submit">{{ calculating ? t('common.loading') : p('calculate') }}</button>
            </fieldset>
          </form>
          <p class="section-note product-assumption">{{ p(kind === 'deposit' ? 'depositAssumption' : 'loanAssumption') }}</p>
          <InlineAlert :message="errorText(quoteError)" />
        </section>
        <section class="panel product-result" aria-labelledby="product-result">
          <header class="product-result-header">
            <h2 id="product-result">{{ p('result') }}</h2>
            <button v-if="quote && quote.terms.kind !== 'deposit'" class="button button--quiet" type="button" @click="printCalculation(quote)">{{ p('savePdf') }}</button>
          </header>
          <template v-if="quote">
            <ProductProjection :result="quote" />
            <div class="product-actions">
              <button v-if="!quote.id" class="button button--primary" type="button" :disabled="busy" @click="save">
                {{ saving ? t('common.loading') : p('save') }}
              </button>
              <p v-else role="status">{{ p('saved') }}</p>
              <InlineAlert :message="errorText(saveError)" />
            </div>
          </template>
          <p v-else class="section-note" role="status">{{ calculating ? t('common.loading') : p('resultEmpty') }}</p>
        </section>
      </div>
    </template>
    <section class="panel product-history" aria-labelledby="product-history">
      <h2 id="product-history">{{ p('history') }}</h2>
      <CabinetFetchNotice v-if="historyError" :code="historyError" @retry="retryHistory" />
      <p v-if="historyLoading && !applications.length" class="section-note" role="status">{{ t('common.loading') }}</p>
      <p v-if="!historyError && !historyLoading && !applications.length" class="section-note">{{ p('historyEmpty') }}</p>
      <ul v-if="applications.length" class="product-applications">
        <li v-for="item in applications" :key="item.id">
          <div class="application-summary">
            <div class="application-overview">
              <h3>{{ p(item.terms.kind) }} · {{ money(item.principalMinor) }}</h3>
              <p class="section-note">{{ productDay(item.startDate, locale) }} · {{ p('months', { count: item.terms.termMonths }) }} · {{ p(item.status) }}</p>
            </div>
            <button
              class="button button--quiet" type="button" :aria-expanded="openedId === item.id"
              :aria-controls="openedId === item.id ? 'application-' + item.id : undefined" @click="openApplication(item.id)"
            >{{ p(openedId === item.id ? 'hideDetails' : 'showDetails') }}</button>
          </div>
          <div v-if="openedId === item.id" :id="'application-' + item.id" class="application-detail">
            <p v-if="detailLoading" class="section-note" role="status">{{ t('common.loading') }}</p>
            <CabinetFetchNotice v-if="detailError" :code="detailError" @retry="loadApplication(item.id)" />
            <template v-if="detail">
              <button v-if="detail.terms.kind !== 'deposit'" class="button button--quiet" type="button" @click="printCalculation(detail)">{{ p('savePdf') }}</button>
              <p v-if="detail.terms.kind === 'mortgage'" class="section-note">
                {{ p('propertyPrice') }} {{ money(detail.terms.amountMinor) }} ·
                {{ p('downPayment') }} {{ money(detail.terms.downPaymentMinor) }}
              </p>
              <p v-if="detail.terms.repaymentMethod" class="section-note">{{ p(detail.terms.repaymentMethod) }}</p>
              <ProductProjection :result="detail" />
            </template>
          </div>
        </li>
      </ul>
      <button v-if="nextCursor && !historyError" class="button button--quiet" type="button" :disabled="historyLoading" @click="loadHistory(nextCursor)">
        {{ historyLoading ? t('common.loading') : p('more') }}
      </button>
    </section>
    <Teleport to="body">
      <article v-if="printResult" class="calculation-print" :lang="locale">
        <header>
          <p>ZUma Bank</p>
          <h1>{{ p(printResult.terms.kind) }} · {{ p('result') }}</h1>
          <p>{{ p('months', { count: printResult.terms.termMonths }) }} · {{ p(printResult.terms.repaymentMethod) }}</p>
          <p v-if="printResult.terms.kind === 'mortgage'">
            {{ p('propertyPrice') }} {{ money(printResult.terms.amountMinor) }} · {{ p('downPayment') }} {{ money(printResult.terms.downPaymentMinor) }}
          </p>
          <p>{{ p('loanAssumption') }}</p>
        </header>
        <ProductProjection :result="printResult" />
      </article>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { PhBank, PhHouseLine, PhPiggyBank } from '@phosphor-icons/vue';
import { apiErrorCode, apiRequest } from '../api.js';
import CabinetFetchNotice from '../components/CabinetFetchNotice.vue';
import InlineAlert from '../components/InlineAlert.vue';
import MoneyField from '../components/MoneyField.vue';
import ProductProjection from '../components/ProductProjection.vue';
import { useI18n } from '../i18n/index.js';
import { p, productDay, productRate } from '../i18n/products.js';
import { session } from '../state/session.js';
import { formatKzt, parseKztToMinor } from '../utils/format.js';

const { locale, t } = useI18n();
const icons = { credit: PhBank, mortgage: PhHouseLine, deposit: PhPiggyBank };
const amountLabels = { credit: 'loanAmount', mortgage: 'propertyPrice', deposit: 'depositAmount' };
const kind = ref('credit');
const form = reactive({
  credit: { amount: '1000000', termMonths: 12, repaymentMethod: 'annuity' },
  mortgage: { amount: '25000000', downPayment: '5000000', termMonths: 180, repaymentMethod: 'annuity' },
  deposit: { amount: '1000000', termMonths: 6 },
});
const fields = computed(() => form[kind.value]);
const catalog = ref([]);
const catalogError = ref('');
const product = computed(() => catalog.value.find(item => item.kind === kind.value));
const quote = ref(null);
const printResult = ref(null);
const quoteError = ref('');
const saveError = ref('');
const calculating = ref(false);
const saving = ref(false);
const busy = computed(() => calculating.value || saving.value);
const applications = ref([]);
const nextCursor = ref(null);
const historyLoading = ref(false);
const historyError = ref('');
const openedId = ref(null);
const detail = ref(null);
const detailLoading = ref(false);
const detailError = ref('');
const storageKey = `zuma.products.pending.${session.user?.id}`;
let saveRequest;
let historyGeneration = 0;
let historyFailedCursor;

async function printCalculation(result) {
  if (printResult.value) return;
  printResult.value = result;
  await nextTick();
  if (!printResult.value) return;
  document.body.classList.add('printing-calculation');
  window.addEventListener('afterprint', finishPrint, { once: true });
  window.print();
}

function finishPrint() {
  window.removeEventListener('afterprint', finishPrint);
  document.body.classList.remove('printing-calculation');
  printResult.value = null;
}
onUnmounted(finishPrint);

try {
  saveRequest = JSON.parse(sessionStorage.getItem(storageKey));
} catch {
  saveRequest = null;
}

const input = computed(() => {
  const { amount, termMonths, repaymentMethod, downPayment } = fields.value;
  const terms = { kind: kind.value, amountMinor: parseKztToMinor(amount), termMonths };
  if (kind.value !== 'deposit') terms.repaymentMethod = repaymentMethod;
  if (kind.value === 'mortgage') terms.downPaymentMinor = parseKztToMinor(downPayment);
  return terms;
});
const fingerprint = computed(() => JSON.stringify(input.value));
const depositRate = computed(() => product.value?.rates?.find(rate => rate.termMonths === fields.value.termMonths));
const nominalRate = computed(() => productRate(depositRate.value?.nominalBps ?? product.value?.publishedRateBps?.[0], locale.value));
const effectiveRate = computed(() => {
  if (depositRate.value) return productRate(depositRate.value.effectiveBps, locale.value);
  return product.value?.publishedEffectiveBps?.map(rate => productRate(rate, locale.value)).join('–');
});

const money = amount => formatKzt(amount, locale.value);
const errorText = code => {
  if (!code) return '';
  return code === 'VALIDATION_FAILED' ? p('invalid') : t('errors.' + code);
};

watch(fingerprint, () => {
  quote.value = null;
  quoteError.value = '';
  saveError.value = '';
});

async function loadCatalog() {
  catalogError.value = '';
  try {
    catalog.value = (await apiRequest('/products/catalog')).items;
  } catch (error) {
    catalogError.value = apiErrorCode(error);
  }
}

async function calculate() {
  if (busy.value) return;
  quote.value = null;
  quoteError.value = '';
  saveError.value = '';
  calculating.value = true;
  try {
    quote.value = await apiRequest('/products/quote', { method: 'POST', body: input.value });
  } catch (error) {
    quoteError.value = apiErrorCode(error);
  } finally {
    calculating.value = false;
  }
}

function rememberRequest(request) {
  saveRequest = request;
  try {
    if (request) sessionStorage.setItem(storageKey, JSON.stringify(request));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // The same key remains available for retries while the view is open.
  }
}

async function save() {
  if (!quote.value || quote.value.id || busy.value) return;
  saveError.value = '';
  saving.value = true;
  try {
    if (saveRequest?.fingerprint !== fingerprint.value) {
      rememberRequest({ fingerprint: fingerprint.value, key: globalThis.crypto.randomUUID() });
    }
    quote.value = await apiRequest('/products/applications', {
      method: 'POST', body: input.value, headers: { 'Idempotency-Key': saveRequest.key },
    });
    rememberRequest(null);
    await loadHistory();
  } catch (error) {
    saveError.value = apiErrorCode(error);
  } finally {
    saving.value = false;
  }
}

async function loadHistory(before) {
  const generation = ++historyGeneration;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    const result = await apiRequest('/products/applications' + query);
    if (generation !== historyGeneration) return;
    applications.value = before ? [...applications.value, ...result.items] : result.items;
    nextCursor.value = result.nextCursor;
    if (openedId.value && !applications.value.some(item => item.id === openedId.value)) openedId.value = null;
  } catch (error) {
    if (generation === historyGeneration) {
      historyFailedCursor = before;
      historyError.value = apiErrorCode(error);
    }
  } finally {
    if (generation === historyGeneration) historyLoading.value = false;
  }
}

function retryHistory() {
  loadHistory(historyFailedCursor);
}

function openApplication(id) {
  if (openedId.value === id) {
    openedId.value = null;
    return;
  }
  openedId.value = id;
  loadApplication(id);
}

async function loadApplication(id) {
  detail.value = null;
  detailLoading.value = true;
  detailError.value = '';
  try {
    const result = await apiRequest('/products/applications/' + encodeURIComponent(id));
    if (openedId.value === id) detail.value = result;
  } catch (error) {
    if (openedId.value === id) detailError.value = apiErrorCode(error);
  } finally {
    if (openedId.value === id) detailLoading.value = false;
  }
}

onMounted(() => {
  loadCatalog();
  loadHistory();
});
</script>

<style scoped>
.products-page { display: grid; gap: 1.15rem; }
.products-page h2 { margin: 0 0 .9rem; font-size: 1.1rem; }
.products-selector {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(9.5rem, 100%), 1fr)); gap: .65rem;
}
.product-choice {
  display: flex; align-items: center; gap: .65rem; padding: .8rem 1rem; min-width: 0;
  border: 1px solid var(--line); border-radius: .7rem; background: var(--surface); color: var(--ink);
  font: inherit; font-weight: 600; text-align: left; cursor: pointer;
}
.product-choice svg { flex: none; }
.product-choice[aria-pressed="true"] {
  background: color-mix(in srgb, var(--accent) 12%, var(--surface)); border-color: var(--accent);
}
.product-choice:disabled { cursor: default; }
.products-workspace { display: grid; grid-template-columns: minmax(16rem, 1fr) minmax(0, 1.6fr); gap: .85rem; align-items: start; }
.product-rates { display: grid; gap: .55rem; margin: 0; }
.product-rates div { display: flex; justify-content: space-between; gap: .75rem; font-size: .84rem; }
.product-rates dt { color: var(--muted); }
.product-rates dd { margin: 0; text-align: right; white-space: nowrap; font-weight: 650; }
.product-source { margin: .55rem 0 .9rem; }
.product-source a { color: inherit; text-decoration: underline; }
.product-fields { display: grid; gap: .8rem; min-width: 0; padding: 0; margin: 0; border: 0; }
.product-fields button { justify-self: start; }
.product-assumption { margin: .75rem 0 0; }
.product-actions { margin-top: .85rem; }
.product-result-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .45rem 1rem; margin-bottom: .75rem; }
.product-result-header h2 { margin: 0; }
.product-actions p { margin: 0; font-size: .86rem; }
.product-applications { display: grid; gap: .6rem; list-style: none; margin: 0 0 .75rem; padding: 0; }
.product-applications li { min-width: 0; border: 1px solid var(--line); border-radius: .65rem; padding: .7rem .8rem; }
.application-summary { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: center; gap: .55rem; }
.application-overview h3 { font-size: .98rem; margin: 0; }
.application-overview p { margin: .2rem 0 0; }
.application-detail { display: grid; gap: .35rem; margin-top: .7rem; }
.application-detail p { margin: 0; }
@media (max-width: 920px) {
  .products-workspace { grid-template-columns: minmax(0, 1fr); }
}
</style>

<style>
.calculation-print { display: none; }
@media print {
  @page { size: A4; margin: 14mm; }
  body.printing-calculation { margin: 0; background: white; color: black; }
  body.printing-calculation > :not(.calculation-print) { display: none !important; }
  .calculation-print {
    display: block; color-scheme: light; color: black; font: 10pt/1.4 Arial, sans-serif;
    --surface: white; --canvas: white; --muted: #333; --line: #bbb;
  }
  .calculation-print h1 { margin: 0; color: black; font-size: 20pt; }
  .calculation-print header { break-inside: avoid; }
  .calculation-print header p { margin: 0 0 .4em; }
  .calculation-print .projection-metrics { margin-block-start: 1em; }
  .calculation-print .projection-metrics > div, .calculation-print tr { break-inside: avoid; }
  .calculation-print .projection-schedule summary { list-style: none; }
  .calculation-print .schedule-scroll { max-height: none; overflow: visible; }
  .calculation-print .schedule-scroll thead { position: static; }
  .calculation-print .schedule-scroll :is(th, td) { padding: .28rem .32rem; white-space: normal; }
}
</style>
