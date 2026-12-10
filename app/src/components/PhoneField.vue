<template>
  <div class="fixed-phone">
    <span aria-hidden="true">+7</span>
    <input v-bind="$attrs" type="tel" inputmode="numeric" autocomplete="tel-national"
      :value="phoneFieldDigits(phone)" :pattern="allowLegacy ? '[067][0-9]{9}' : '[67][0-9]{9}'"
      placeholder="7__ ___ __ __" @input="update" />
  </div>
</template>

<script setup>
import { phoneFieldDigits } from '../../shared/phone.mjs';

defineOptions({ inheritAttrs: false });
defineProps({ allowLegacy: Boolean });
const phone = defineModel({ type: String, default: '' });

function update(event) {
  const digits = phoneFieldDigits(event.target.value);
  event.target.value = digits;
  phone.value = digits;
}
</script>

<style scoped>
.fixed-phone { display: grid; position: relative; min-width: 0; }
.fixed-phone > span { position: absolute; inset-inline-start: .85rem; align-self: center; pointer-events: none; }
.fixed-phone > input { min-width: 0; padding-inline-start: 2.7rem; }
</style>
