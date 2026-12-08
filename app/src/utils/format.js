const localeTags = { ru: 'ru-KZ', kk: 'kk-KZ', en: 'en-US' };

export function formatKzt(minor = 0, locale = 'ru') {
  const amount = Number.isSafeInteger(Number(minor)) ? Number(minor) : 0;
  const whole = Math.trunc(amount / 100);
  const tiyn = Math.abs(amount % 100).toString().padStart(2, '0');
  const wholeText = new Intl.NumberFormat(localeTags[locale] || localeTags.ru, { maximumFractionDigits: 0 }).format(whole);
  const decimalSeparator = locale === 'en' ? '.' : ',';
  return `${wholeText}${decimalSeparator}${tiyn} ₸`;
}

export function parseKztToMinor(input) {
  const value = String(input).trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [wholeText, fractionText = ''] = value.split('.');
  const whole = Number(wholeText);
  if (!Number.isSafeInteger(whole)) return null;
  const minor = whole * 100 + Number(fractionText.padEnd(2, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

export function formatDate(date, locale = 'ru') {
  if (!date) return '—';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat(localeTags[locale] || localeTags.ru, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
}

export function formatPhoneInput(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8') && digits.length === 11) return `+7${digits.slice(1)}`;
  if (digits.startsWith('7')) return `+${digits.slice(0, 11)}`;
  if (digits.length <= 10) return `+7${digits}`;
  return `+${digits.slice(0, 11)}`;
}
