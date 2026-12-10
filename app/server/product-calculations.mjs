import { ServiceError } from './auth-service.mjs';

const checkedOn = '2026-12-09';
const monthlyRateDivisor = 120_000;
const repaymentMethods = ['annuity', 'equal-principal'];

export const productCatalog = [
  {
    kind: 'credit',
    minAmountMinor: 6_000_000,
    maxAmountMinor: 800_000_000,
    minTermMonths: 6,
    maxTermMonths: 60,
    repaymentMethods,
    publishedRateBps: [1400, 3800],
    publishedEffectiveBps: [2833, 4542],
    source: { bank: 'Bank CenterCredit', product: 'Кредит наличными', url: 'https://www.bcc.kz/personal/loans/cash-credit/', checkedOn },
  },
  {
    kind: 'mortgage',
    minAmountMinor: 100_000_000,
    maxAmountMinor: 15_000_000_000,
    minPrincipalMinor: 10_000_000,
    minDownPaymentBps: 2000,
    minTermMonths: 36,
    maxTermMonths: 180,
    repaymentMethods,
    publishedRateBps: [2055, 2185],
    publishedEffectiveBps: [2360, 2480],
    source: { bank: 'Bank CenterCredit', product: '#Ипотека', url: 'https://www.bcc.kz/personal/ipoteka/', checkedOn },
  },
  {
    kind: 'deposit',
    minAmountMinor: 100_000,
    maxAmountMinor: 15_000_000_000,
    rates: [
      { termMonths: 6, nominalBps: 1432, effectiveBps: 1530 },
      { termMonths: 12, nominalBps: 1406, effectiveBps: 1500 },
    ],
    source: { bank: 'Halyk Bank', product: 'Универсальный', url: 'https://halykbank.kz/s3/media/Deposits/2026/11/RUS_Stavki_5112026.pdf#page=1', checkedOn },
  },
];

function validate(condition) {
  if (!condition) throw new ServiceError('VALIDATION_FAILED', 422);
}

export function productTerms(input) {
  validate(input && typeof input === 'object' && !Array.isArray(input));
  const { kind, amountMinor, termMonths, repaymentMethod, downPaymentMinor } = input;
  const product = productCatalog.find(entry => entry.kind === kind);
  validate(product);
  const fields = ['kind', 'amountMinor', 'termMonths'];
  const terms = { kind, amountMinor, termMonths };
  let { publishedRateBps, publishedEffectiveBps } = product;
  validate(Number.isSafeInteger(amountMinor) && amountMinor >= product.minAmountMinor && amountMinor <= product.maxAmountMinor);
  validate(Number.isSafeInteger(termMonths));
  if (kind === 'deposit') {
    const depositRate = product.rates.find(rate => rate.termMonths === termMonths);
    validate(depositRate);
    publishedRateBps = [depositRate.nominalBps, depositRate.nominalBps];
    publishedEffectiveBps = [depositRate.effectiveBps, depositRate.effectiveBps];
  } else {
    validate(termMonths >= product.minTermMonths && termMonths <= product.maxTermMonths);
    validate(product.repaymentMethods.includes(repaymentMethod));
    fields.push('repaymentMethod');
    terms.repaymentMethod = repaymentMethod;
  }
  if (kind === 'mortgage') {
    validate(Number.isSafeInteger(downPaymentMinor)
      && downPaymentMinor >= Math.ceil(amountMinor * product.minDownPaymentBps / 10_000)
      && downPaymentMinor <= amountMinor - product.minPrincipalMinor);
    fields.push('downPaymentMinor');
    terms.downPaymentMinor = downPaymentMinor;
  }
  validate(Object.keys(input).every(field => fields.includes(field)));
  return {
    terms,
    rate: { nominalBps: publishedRateBps[0], publishedRateBps, publishedEffectiveBps, source: product.source },
  };
}

const dateInKazakhstan = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Almaty',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function productDate(date) {
  const parts = Object.fromEntries(dateInKazakhstan.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function monthDate(date, months) {
  const [year, month, day] = date.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first.toISOString().slice(0, 10);
}

function loanResult(terms, rate, startDate, principalMinor) {
  const monthlyRate = rate.nominalBps / monthlyRateDivisor;
  const annuity = Math.round(monthlyRate
    ? principalMinor * monthlyRate / (1 - (1 + monthlyRate) ** -terms.termMonths)
    : principalMinor / terms.termMonths);
  const schedule = [];
  let balanceMinor = principalMinor;
  let interestMinor = 0;
  for (let month = 1; month <= terms.termMonths; month++) {
    const interest = Math.round(balanceMinor * rate.nominalBps / monthlyRateDivisor);
    const installmentPrincipal = terms.repaymentMethod === 'annuity'
      ? annuity - interest
      : Math.round(principalMinor * month / terms.termMonths) - (principalMinor - balanceMinor);
    const principal = month === terms.termMonths ? balanceMinor : Math.min(installmentPrincipal, balanceMinor);
    balanceMinor -= principal;
    interestMinor += interest;
    schedule.push({
      month, date: monthDate(startDate, month), amountMinor: principal + interest,
      principalMinor: principal, interestMinor: interest, balanceMinor,
    });
  }
  return {
    status: 'simulated',
    interestMinor,
    totalMinor: principalMinor + interestMinor,
    firstPaymentMinor: schedule[0].amountMinor,
    lastPaymentMinor: schedule.at(-1).amountMinor,
    schedule,
  };
}

function depositResult(terms, rate, startDate, asOfDate, maturityDate) {
  let balanceMinor = terms.amountMinor;
  let accruedInterestMinor = 0;
  let priorDate = startDate;
  for (let month = 1; month <= terms.termMonths; month++) {
    const date = monthDate(startDate, month);
    const interest = Math.round(balanceMinor * rate.nominalBps / monthlyRateDivisor);
    balanceMinor += interest;
    if (asOfDate >= date) {
      accruedInterestMinor += interest;
    } else if (asOfDate > priorDate) {
      // A partial period accrues in proportion to the calendar days elapsed in that period.
      const elapsed = Date.parse(asOfDate) - Date.parse(priorDate);
      const duration = Date.parse(date) - Date.parse(priorDate);
      accruedInterestMinor += Math.round(interest * elapsed / duration);
    }
    priorDate = date;
  }
  return {
    status: asOfDate >= maturityDate ? 'matured' : 'active',
    accruedInterestMinor,
    interestMinor: balanceMinor - terms.amountMinor,
    totalMinor: balanceMinor,
  };
}

export function calculateProduct(terms, rate, startDate, asOfDate = startDate) {
  const principalMinor = terms.amountMinor - (terms.downPaymentMinor ?? 0);
  const maturityDate = monthDate(startDate, terms.termMonths);
  const result = terms.kind === 'deposit'
    ? depositResult(terms, rate, startDate, asOfDate, maturityDate)
    : loanResult(terms, rate, startDate, principalMinor);
  return { terms, rate, startDate, maturityDate, principalMinor, ...result };
}
