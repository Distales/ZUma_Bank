<template>
  <div class="product-projection">
    <dl class="projection-metrics">
      <div v-for="[label, value] in metrics" :key="label">
        <dt>{{ p(label) }}</dt>
        <dd>{{ value }}</dd>
      </div>
    </dl>
    <p class="section-note projection-source">
      {{ p('nominal') }} {{ productRate(result.rate.nominalBps, locale) }} ·
      <a :href="result.rate.source.url" target="_blank" rel="noopener noreferrer">{{ p('source', {
        bank: result.rate.source.bank, product: result.rate.source.product, date: productDay(result.rate.source.checkedOn, locale),
      }) }}</a>
    </p>
    <details v-if="result.schedule?.length" class="projection-schedule" open>
      <summary>{{ p('schedule') }}</summary>
      <div class="schedule-scroll" role="region" :aria-label="p('schedule')" tabindex="0">
        <table :aria-label="p('schedule')">
          <thead>
            <tr>
              <th scope="col">{{ p('month') }}</th>
              <th scope="col">{{ p('date') }}</th>
              <th scope="col">{{ p('payment') }}</th>
              <th scope="col">{{ p('principal') }}</th>
              <th scope="col">{{ p('interest') }}</th>
              <th scope="col">{{ p('balance') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in result.schedule" :key="row.month">
              <th scope="row">{{ row.month }}</th>
              <td>{{ productDay(row.date, locale) }}</td>
              <td>{{ money(row.amountMinor) }}</td>
              <td>{{ money(row.principalMinor) }}</td>
              <td>{{ money(row.interestMinor) }}</td>
              <td>{{ money(row.balanceMinor) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from '../i18n/index.js';
import { p, productDay, productRate } from '../i18n/products.js';
import { formatKzt } from '../utils/format.js';

const props = defineProps({ result: { type: Object, required: true } });
const { locale } = useI18n();
const money = value => formatKzt(value, locale.value);
const metrics = computed(() => {
  const value = props.result;
  if (value.terms.kind === 'deposit') return [
    ['depositAmount', money(value.principalMinor)],
    ['accrued', money(value.accruedInterestMinor)],
    ['depositInterest', money(value.interestMinor)],
    ['depositTotal', money(value.totalMinor)],
    ['maturity', productDay(value.maturityDate, locale.value)],
  ];
  return [
    ['principal', money(value.principalMinor)],
    ['firstPayment', money(value.firstPaymentMinor)],
    ['lastPayment', money(value.lastPaymentMinor)],
    ['loanInterest', money(value.interestMinor)],
    ['loanTotal', money(value.totalMinor)],
    ['maturity', productDay(value.maturityDate, locale.value)],
  ];
});
</script>

<style scoped>
.projection-metrics {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(9rem, 100%), 1fr));
  gap: .65rem; margin: 0;
}
.projection-metrics div {
  display: grid; gap: .35rem; align-content: start; padding: .65rem .75rem;
  background: var(--canvas); border: 1px solid var(--line); border-radius: .65rem;
}
.projection-metrics dt { color: var(--muted); font-size: .8rem; }
.projection-metrics dd { margin: 0; font-weight: 650; font-variant-numeric: tabular-nums; }
.projection-source { margin: .7rem 0 0; }
.projection-source a { color: inherit; text-decoration: underline; }
.projection-schedule { min-width: 0; margin-top: 1rem; }
.projection-schedule summary { width: fit-content; margin-bottom: .5rem; cursor: pointer; font-weight: 600; }
.schedule-scroll { max-height: 21rem; overflow: auto; border: 1px solid var(--line); border-radius: .6rem; }
.schedule-scroll table { width: 100%; border-spacing: 0; font-variant-numeric: tabular-nums; font-size: .82rem; }
.schedule-scroll thead { position: sticky; top: 0; background: var(--surface); }
.schedule-scroll :is(th, td) { padding: .5rem .65rem; border-bottom: 1px solid var(--line); white-space: nowrap; text-align: right; }
.schedule-scroll :is(th:first-child, th:nth-child(2), td:nth-child(2)) { text-align: left; }
.schedule-scroll tr:last-child :is(th, td) { border-bottom: 0; }
</style>
