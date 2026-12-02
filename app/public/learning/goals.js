import { tr } from './lab.js';

const form = document.querySelector('#goal-form');
const input = document.querySelector('#goal-input');
const list = document.querySelector('#goal-list');
const error = document.querySelector('#goal-error');
const empty = document.querySelector('#goal-empty');
const count = document.querySelector('#goal-count');

function updateCount() {
  empty.hidden = list.children.length > 0;
  count.textContent = String(list.querySelectorAll('input:not(:checked)').length);
}

function translateRemove(button) {
  const name = button.closest('li').querySelector('label span').textContent;
  button.textContent = tr('remove');
  button.setAttribute('aria-label', tr('removeGoal') + ' — ' + name);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = input.value.trim();
  if (!title) {
    input.setAttribute('aria-invalid', 'true');
    error.textContent = tr('goalRequired');
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  error.textContent = '';
  const item = document.createElement('li');
  item.className = 'goal-list__item';

  const label = document.createElement('label');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  const name = document.createElement('span');
  name.textContent = title;
  label.append(checkbox, name);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'goal-list__remove';
  item.append(label, remove);
  translateRemove(remove);
  list.append(item);
  input.value = '';
  input.focus();
  updateCount();
});

list.addEventListener('change', updateCount);
list.addEventListener('click', (event) => {
  const button = event.target.closest('.goal-list__remove');
  if (!button) return;
  const item = button.closest('li');
  const next = item.nextElementSibling || item.previousElementSibling;
  item.remove();
  (next?.querySelector('.goal-list__remove') || input).focus();
  updateCount();
});

document.addEventListener('lab:locale', () => {
  list.querySelectorAll('.goal-list__remove').forEach(translateRemove);
  if (input.hasAttribute('aria-invalid')) error.textContent = tr('goalRequired');
});
