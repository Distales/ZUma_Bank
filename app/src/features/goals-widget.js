// Render the lesson with native DOM nodes and delegate row events to the list.
export function mountGoalsList(list, { onComplete, onRemove }) {
  const events = new AbortController();
  list.addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[type="checkbox"]');
    if (checkbox) onComplete(checkbox.closest('li').dataset.goal, checkbox.checked);
  }, { signal: events.signal });
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) onRemove(button.closest('li').dataset.goal);
  }, { signal: events.signal });

  return {
    render(items, busy, removeText) {
      const focused = list.contains(document.activeElement) ? document.activeElement : null;
      const focusedId = focused?.closest('li')?.dataset.goal;
      const rows = new Map();
      for (const item of items) {
        const row = document.createElement('li');
        row.dataset.goal = item.id;
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = item.completed;
        checkbox.disabled = busy;
        const title = document.createElement('span');
        title.textContent = item.title;
        label.append(checkbox, title);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'button button--quiet';
        remove.textContent = removeText;
        remove.setAttribute('aria-label', removeText + ' — ' + item.title);
        remove.disabled = busy;
        row.append(label, remove);
        rows.set(item.id, row);
      }
      list.replaceChildren(...rows.values());
      if (focusedId && !busy) rows.get(focusedId)?.querySelector(focused.localName)?.focus();
    },
    destroy() { events.abort(); },
  };
}
