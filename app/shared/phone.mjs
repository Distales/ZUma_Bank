export function isKazakhstanPhone(number, { allowLegacy = false } = {}) {
  if (typeof number !== 'string' || number.length !== 12) return false;
  return (allowLegacy ? /^\+7[067][0-9]{9}$/ : /^\+7[67][0-9]{9}$/).test(number);
}

export function phoneFieldDigits(input) {
  const compact = String(input ?? '').replace(/[\s()-]/g, '');
  return compact.startsWith('+7') ? compact.slice(2) : compact;
}

export function formatPhoneInput(input, options) {
  const number = '+7' + phoneFieldDigits(input);
  return isKazakhstanPhone(number, options) ? number : null;
}
