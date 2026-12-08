import { SaxesParser } from 'saxes';
import { ServiceError } from './auth-service.mjs';

const source = 'National Bank of Kazakhstan';
const feedUrl = 'https://nationalbank.kz/rss/rates_all.xml';
const cacheMs = 20 * 60_000;
const displayedFirst = ['USD', 'EUR', 'RUB'];
const fields = new Set(['title', 'pubDate', 'description', 'quant']);

function parseDate(value = '') {
  const parts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  if (!parts) return null;
  const [, day, month, year] = parts;
  const date = [year, month, day].join('-');
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(date) ? date : null;
}

function readRateFeed(xml) {
  const byDate = new Map();
  const parser = new SaxesParser();
  const path = [];
  let entry;
  parser.on('doctype', () => { throw new Error('Unexpected feed document type'); });
  parser.on('opentag', ({ name }) => {
    path.push(name);
    if (path.length === 3 && path.join('/') === 'rss/channel/item') entry = {};
  });
  function collectText(text) {
    const field = path.at(-1);
    if (entry && path.length === 4 && fields.has(field)) entry[field] = (entry[field] ?? '') + text;
  }
  parser.on('text', collectText);
  parser.on('cdata', collectText);
  parser.on('closetag', () => {
    if (entry && path.length === 3) {
      const [currency, rawDate, rateKzt, unitText] = ['title', 'pubDate', 'description', 'quant']
        .map(field => entry[field]?.trim());
      const date = parseDate(rawDate);
      const units = Number(unitText);
      if (date && /^[A-Z]{3}$/.test(currency ?? '') && /^\d+(?:\.\d+)?$/.test(rateKzt ?? '') &&
          Number(rateKzt) > 0 && Number.isInteger(units) && units > 0 && units <= 1_000_000) {
        if (!byDate.has(date)) byDate.set(date, new Map());
        byDate.get(date).set(currency, { currency, units, rateKzt });
      }
      entry = undefined;
    }
    path.pop();
  });
  parser.write(xml).close();
  const date = [...byDate.keys()].sort().at(-1);
  if (!date) throw new Error('No dated rates in feed');
  const rates = byDate.get(date);
  const first = displayedFirst.map(currency => rates.get(currency)).filter(Boolean);
  const rest = [...rates.values()].filter(rate => !displayedFirst.includes(rate.currency));
  return { baseCurrency: 'KZT', date, source, rates: [...first, ...rest] };
}

async function readLimitedBody(response) {
  if (!response.ok || !response.body) throw new Error('Rates feed unavailable');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 512 * 1024) throw new Error('Rates feed exceeded the allowed size');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createRatesService(fetcher = fetch) {
  let cached;
  let refreshAfter = 0;
  let pending;
  return async function getRates() {
    if (Date.now() < refreshAfter) {
      if (cached) return cached;
      throw new ServiceError('RATES_UNAVAILABLE', 503);
    }
    // A single upstream request serves everyone until the cache is refreshed.
    pending ??= (async () => {
      try {
        const response = await fetcher(feedUrl, {
          redirect: 'error',
          signal: AbortSignal.timeout(5_000),
        });
        cached = readRateFeed(await readLimitedBody(response));
        refreshAfter = Date.now() + cacheMs;
        return cached;
      } catch {
        cached = undefined;
        refreshAfter = Date.now() + 60_000;
        throw new ServiceError('RATES_UNAVAILABLE', 503);
      }
    })().finally(() => { pending = undefined; });
    return pending;
  };
}
