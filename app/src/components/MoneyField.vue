<template>
  <input :value="groupMoneyInput(model)" type="text" inputmode="decimal" @beforeinput="skipSpace" @input="update" />
</template>

<script setup>
import { groupMoneyInput } from '../utils/format.js';

const model = defineModel({ type: String, default: '' });

function skipSpace(event) {
  const input = event.target;
  const start = input.selectionStart;
  if (start !== input.selectionEnd) return;
  if (event.inputType === 'deleteContentBackward' && input.value[start - 1] === ' ') {
    input.setSelectionRange(start - 1, start - 1);
  } else if (event.inputType === 'deleteContentForward' && input.value[start] === ' ') {
    input.setSelectionRange(start + 1, start + 1);
  }
}

function update(event) {
  const input = event.target;
  let remaining = input.value.slice(0, input.selectionStart).replace(/\s/g, '').length;
  const value = input.value.replace(/\s/g, '');
  const grouped = groupMoneyInput(value);
  if (input.value !== grouped) {
    let cursor = 0;
    while (cursor < grouped.length && remaining > 0) {
      if (grouped[cursor] !== ' ') remaining -= 1;
      cursor += 1;
    }
    input.value = grouped;
    input.setSelectionRange(cursor, cursor);
  }
  model.value = value;
}
</script>
