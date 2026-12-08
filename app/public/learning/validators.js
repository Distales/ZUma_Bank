import { tr } from './lab.js';

const form = document.querySelector('#validator-form');
const result = document.querySelector('#validator-result');
const patterns = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  password: /^(?=.*[A-Za-z])(?=.*\d).{8,}$/,
  phone: /^\+7\d{10}$/,
};

function validate(focusError) {
  let firstInvalid = null;
  for (const [name, pattern] of Object.entries(patterns)) {
    const field = form.elements.namedItem(name);
    const value = name === 'password' ? field.value : field.value.trim();
    const ok = pattern.test(value);
    field.setAttribute('aria-invalid', String(!ok));
    document.getElementById('error-' + name).textContent = ok ? '' : tr(name + 'Error');
    if (!ok && !firstInvalid) firstInvalid = field;
  }
  result.textContent = tr(firstInvalid ? 'invalid' : 'valid');
  if (focusError) firstInvalid?.focus();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  validate(true);
});
document.addEventListener('lab:locale', () => {
  if (result.textContent) validate(false);
});
