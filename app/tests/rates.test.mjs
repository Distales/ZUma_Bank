import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server/app.mjs';

const feed = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>Official exchange rates</title>
<item><title>AUD</title><pubDate>08.12.2026</pubDate><description>302.67</description><quant>1</quant></item>
<item><title>USD</title><pubDate>08.12.2026</pubDate><description>512.40</description><quant>1</quant></item>
<item><title>JPY</title><pubDate>08.12.2026</pubDate><description>323.13</description><quant>100</quant></item>
</channel></rss>`;

async function serve(t, ratesFetcher) {
  const server = createApp({
    pool: {}, ratesFetcher, challengeSecret: 'rates-test-secret-with-at-least-32-bytes',
    turnstileSecret: 'unused', allowedOrigins: ['http://localhost'],
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return () => fetch(`http://127.0.0.1:${server.address().port}/api/v1/rates`);
}

test('rates use the official publication date, preserve the quote unit and share one fetch', async t => {
  let calls = 0;
  const read = await serve(t, async url => {
    calls += 1;
    assert.equal(url, 'https://nationalbank.kz/rss/rates_all.xml');
    return new Response(feed);
  });
  const responses = await Promise.all([read(), read()]);
  for (const response of responses) {
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.date, '2026-12-08');
    assert.equal(result.source, 'National Bank of Kazakhstan');
    assert.equal(result.baseCurrency, 'KZT');
    assert.deepEqual(result.rates[0], { currency: 'USD', units: 1, rateKzt: '512.40' });
    assert.deepEqual(result.rates.find(item => item.currency === 'JPY'), {
      currency: 'JPY', units: 100, rateKzt: '323.13',
    });
  }
  assert.equal(calls, 1);
});

test('invalid upstream data returns the API error without invented rates', async t => {
  const read = await serve(t, async () => new Response('<html>Temporarily unavailable</html>'));
  const response = await read();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'RATES_UNAVAILABLE');
});
