import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPhoneInput } from '../src/utils/format.js';

test('phone input preserves canonical +7 and never truncates an invalid number', () => {
  assert.equal(formatPhoneInput('7712345678'), '+77712345678');
  assert.equal(formatPhoneInput('+7 (771) 234-56-78'), '+77712345678');
  for (const invalid of ['8705415225', '+7705415225', '+777123456789', '+70012345678', '+17712345678', '8 (771) 234-56-78', '7712345678x']) {
    assert.equal(formatPhoneInput(invalid), null, invalid);
  }
});
