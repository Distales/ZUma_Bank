const form = document.querySelector('#goal-form');
const input = document.querySelector('#goal-input');
const list = document.querySelector('#goal-list');
const emptyMessage = document.querySelector('#goal-empty');
const count = document.querySelector('#goal-count');

function updateCount() {
  const goals = [...list.querySelectorAll('.goal-list__item')];
  count.textContent = String(goals.filter((goal) => !goal.classList.contains('goal-list__item--done')).length);
  emptyMessage.hidden = goals.length > 0;
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = input.value.trim();
  if (!title) return;

  const item = document.createElement('li');
  item.className = 'goal-list__item';
  const label = document.createElement('span');
  label.className = 'goal-list__label';
  label.textContent = title;
  const actions = document.createElement('div');
  actions.className = 'goal-list__actions';
  const completeButton = document.createElement('button');
  completeButton.className = 'goal-list__action';
  completeButton.type = 'button';
  completeButton.dataset.action = 'complete';
  completeButton.setAttribute('aria-label', 'Отметить выполнение');
  completeButton.textContent = '✓';
  const deleteButton = document.createElement('button');
  deleteButton.className = 'goal-list__action goal-list__action--delete';
  deleteButton.type = 'button';
  deleteButton.dataset.action = 'delete';
  deleteButton.setAttribute('aria-label', 'Удалить цель');
  deleteButton.textContent = '×';
  actions.append(completeButton, deleteButton);
  item.append(label, actions);
  list.append(item);
  input.value = '';
  input.focus();
  updateCount();
});

list.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || !list.contains(button)) return;
  const item = button.closest('.goal-list__item');
  if (button.dataset.action === 'delete') item.remove();
  if (button.dataset.action === 'complete') {
    const completed = item.classList.toggle('goal-list__item--done');
    button.setAttribute('aria-label', completed ? 'Вернуть цель в работу' : 'Отметить выполнение');
  }
  updateCount();
});
