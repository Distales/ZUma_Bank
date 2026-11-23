const form = document.querySelector('#validator-form');
const result = document.querySelector('#validator-result');
const patterns = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  password: /^(?=.*[A-Za-z])(?=.*\d).{8,}$/,
  phone: /^\+7\d{10}$/,
};
const messages = {
  email: 'Введите адрес в формате name@example.com.',
  password: 'Для учебного примера используйте 8 символов, букву и цифру.',
  phone: 'Введите номер в формате +7 и ещё 10 цифр.',
};

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form).entries());
  let valid = true;
  for (const name of Object.keys(patterns)) {
    const field = form.elements.namedItem(name);
    const error = form.querySelector(`[data-error-for="${name}"]`);
    const fieldIsValid = patterns[name].test(String(values[name] || '').trim());
    field.setAttribute('aria-invalid', String(!fieldIsValid));
    error.textContent = fieldIsValid ? '' : messages[name];
    valid &&= fieldIsValid;
  }
  result.textContent = valid ? 'Все поля прошли учебную проверку.' : 'Исправьте поля с подсказками.';
});
