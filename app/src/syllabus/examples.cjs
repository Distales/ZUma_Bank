const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

async function demonstrate() {
  const { formatKzt, parseKztToMinor, formatPhoneInput } = await import('../utils/format.js');
  const rows = [
    { direction: 'credit', amount: '1 000,00' },
    { direction: 'credit', amount: '150,25' },
    { direction: 'debit', amount: '500' },
  ];
  const credits = rows
    .filter(({ direction }) => direction === 'credit')
    .map(({ amount }) => parseKztToMinor(amount));
  const total = credits.reduce((sum, amount) => sum + amount, 0);
  assert.equal(total, 115_025);
  assert.equal(formatPhoneInput('+7 (771) 234-56-78'), '+77712345678');
  assert.equal(parseKztToMinor('10,001'), null);

  const order = ['synchronous'];
  const task = delay(0).then(() => order.push('timer'));
  Promise.resolve().then(() => order.push('microtask'));
  await task;
  assert.deepEqual(order, ['synchronous', 'microtask', 'timer']);

  console.log('Credits:', formatKzt(total, 'en'));
  console.log('Event loop:', order.join(' → '));
}

demonstrate().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
