<template>
  <div class="public-page auth-page">
    <SiteHeader />
    <main class="auth-stage" id="main-content">
      <section class="auth-card" aria-labelledby="auth-title">
        <div class="auth-card__eyebrow">{{ t('brand.school') }} <span class="eyebrow-dot" /> ZUma Bank</div>
        <template v-if="stage === 'form'">
          <h1 id="auth-title">{{ t(`auth.${mode}Title`) }}</h1>
          <p class="auth-card__intro">{{ t(`auth.${mode}Text`) }}</p>
          <InlineAlert :message="errorMessage" @dismiss="errorCode = ''" />

          <form v-if="mode === 'login'" class="form-stack" @submit.prevent="login">
            <label class="field"><span>{{ t('fields.identifier') }}</span><input v-model.trim="form.identifier" autocomplete="username" required /></label>
            <label class="field"><span>{{ t('fields.password') }}</span><input v-model="form.password" type="password" autocomplete="current-password" required /></label>
            <button class="button button--primary button--wide" type="submit" :disabled="busy">{{ busy ? t('common.loading') : t('auth.login') }} <span aria-hidden="true">→</span></button>
          </form>

          <form v-else-if="mode === 'register'" class="form-stack" @submit.prevent="startRegistration">
            <div class="form-grid">
              <label class="field"><span>{{ t('fields.firstName') }}</span><input v-model.trim="form.firstName" autocomplete="given-name" required maxlength="80" /></label>
              <label class="field"><span>{{ t('fields.lastName') }}</span><input v-model.trim="form.lastName" autocomplete="family-name" required maxlength="80" /></label>
            </div>
            <label class="field"><span>{{ t('fields.username') }}</span><input v-model.trim="form.username" autocomplete="username" required maxlength="64" /></label>
            <label class="field"><span>{{ t('fields.phone') }}</span><input v-model="form.phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 7__ ___ __ __" pattern="\+7[0-9]{10}" @blur="form.phone = formatPhoneInput(form.phone)" required /></label>
            <div class="form-grid">
              <label class="field"><span>{{ t('fields.password') }}</span><input v-model="form.password" type="password" autocomplete="new-password" required /></label>
              <label class="field"><span>{{ t('fields.repeatPassword') }}</span><input v-model="form.repeatPassword" type="password" autocomplete="new-password" required /></label>
            </div>
            <p class="field-hint">{{ t('auth.passwordHint') }}</p>
            <TurnstileWidget :key="turnstileVersion" v-model="turnstileToken" />
            <button class="button button--primary button--wide" type="submit" :disabled="busy || !turnstileToken || !passwordsMatch">{{ busy ? t('common.loading') : t('auth.register') }} <span aria-hidden="true">→</span></button>
            <p v-if="!passwordsMatch && form.repeatPassword" class="field-error">{{ t('errors.PASSWORDS_DO_NOT_MATCH') }}</p>
          </form>

          <form v-else class="form-stack" @submit.prevent="startRecovery">
            <label class="field"><span>{{ t('fields.phone') }}</span><input v-model="form.phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 7__ ___ __ __" pattern="\+7[0-9]{10}" @blur="form.phone = formatPhoneInput(form.phone)" required /></label>
            <TurnstileWidget :key="turnstileVersion" v-model="turnstileToken" />
            <button class="button button--primary button--wide" type="submit" :disabled="busy || !turnstileToken">{{ busy ? t('common.loading') : t('auth.sendCode') }} <span aria-hidden="true">→</span></button>
          </form>

          <div class="auth-card__bottom">
            <RouterLink v-if="mode === 'login'" to="/recover">{{ t('auth.forgot') }}</RouterLink>
            <RouterLink v-if="mode === 'login'" to="/register">{{ t('auth.toRegister') }}</RouterLink>
            <RouterLink v-if="mode !== 'login'" to="/login">{{ t('auth.toLogin') }}</RouterLink>
          </div>
        </template>

        <template v-else>
          <h1 id="auth-title">{{ stage === 'verify-register' ? t('auth.verifyTitle') : t('auth.recoverTitle') }}</h1>
          <p class="auth-card__intro">{{ stage === 'verify-register' ? t('auth.verifyText') : t('auth.demoNotice') }}</p>
          <InlineAlert :message="errorMessage" @dismiss="errorCode = ''" />
          <div v-if="challenge?.demoCode" class="demo-code" aria-live="polite">
            <small>{{ t('auth.demoCode') }}</small>
            <strong>{{ challenge.demoCode }}</strong>
            <span>{{ expiryText }}</span>
          </div>
          <p class="demo-notice">{{ t('auth.demoNotice') }}</p>
          <form v-if="stage === 'verify-register'" class="form-stack" @submit.prevent="verifyRegistration">
            <label class="field"><span>{{ t('fields.code') }}</span><input v-model.trim="form.code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required /></label>
            <button class="button button--primary button--wide" type="submit" :disabled="busy">{{ busy ? t('common.loading') : t('auth.verify') }} <span aria-hidden="true">→</span></button>
          </form>
          <form v-else class="form-stack" @submit.prevent="finishRecovery">
            <label class="field"><span>{{ t('fields.code') }}</span><input v-model.trim="form.code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required /></label>
            <label class="field"><span>{{ t('fields.newPassword') }}</span><input v-model="form.newPassword" type="password" autocomplete="new-password" required /></label>
            <button class="button button--primary button--wide" type="submit" :disabled="busy">{{ busy ? t('common.loading') : t('auth.finishReset') }} <span aria-hidden="true">→</span></button>
          </form>
          <button class="link-button auth-card__bottom" type="button" @click="backToForm">{{ t('common.back') }}</button>
        </template>
      </section>
      <aside class="auth-aside">
        <p class="auth-aside__label">{{ t('landing.eyebrow') }}</p>
        <p class="auth-aside__quote">{{ t('brand.promise') }}</p>
        <p class="auth-aside__foot">{{ t('landing.disclaimer') }}</p>
      </aside>
    </main>
    <footer class="public-footer"><span class="school-mark__leaf" aria-hidden="true">◒</span><span>{{ t('brand.school') }}</span></footer>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import SiteHeader from '../components/SiteHeader.vue';
import InlineAlert from '../components/InlineAlert.vue';
import TurnstileWidget from '../components/TurnstileWidget.vue';
import { apiRequest, apiErrorCode } from '../api.js';
import { session } from '../state/session.js';
import { formatPhoneInput } from '../utils/format.js';
import { useI18n } from '../i18n/index.js';

const props = defineProps({ mode: { type: String, default: 'login' } });
const router = useRouter();
const route = useRoute();
const { t, locale } = useI18n();
const mode = computed(() => props.mode);
const stage = ref('form');
const busy = ref(false);
const errorCode = ref('');
const challenge = ref(null);
const turnstileToken = ref('');
const turnstileVersion = ref(0);
const form = ref({ firstName: '', lastName: '', username: '', phone: '', identifier: '', password: '', repeatPassword: '', newPassword: '', code: '' });
const passwordsMatch = computed(() => form.value.password === form.value.repeatPassword);
const errorMessage = computed(() => errorCode.value ? t(`errors.${errorCode.value}`) : '');
const expiryText = computed(() => {
  if (!challenge.value?.expiresAt) return '';
  const date = new Date(challenge.value.expiresAt);
  return t('auth.expires', { time: new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit' }).format(date) });
});
watch(mode, () => resetForm());

function resetForm() {
  stage.value = 'form';
  errorCode.value = '';
  challenge.value = null;
  turnstileToken.value = '';
  form.value.code = '';
  turnstileVersion.value += 1;
}

function refreshTurnstile() {
  turnstileToken.value = '';
  turnstileVersion.value += 1;
}

async function runRequest(action) {
  busy.value = true;
  errorCode.value = '';
  try {
    await action();
  } catch (error) {
    errorCode.value = apiErrorCode(error);
  } finally {
    busy.value = false;
  }
}

async function login() {
  await runRequest(async () => {
    const user = await apiRequest('/auth/login', { method: 'POST', body: { identifier: form.value.identifier, password: form.value.password } });
    session.setUser(user);
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/dashboard';
    await router.push(next);
  });
}

async function startRegistration() {
  if (!passwordsMatch.value) return;
  await runRequest(async () => {
    challenge.value = await apiRequest('/auth/register/start', { method: 'POST', body: {
      firstName: form.value.firstName.trim(),
      lastName: form.value.lastName.trim(),
      username: form.value.username.trim(),
      phone: formatPhoneInput(form.value.phone),
      password: form.value.password,
      turnstileToken: turnstileToken.value,
    } });
    stage.value = 'verify-register';
    refreshTurnstile();
  });
}

async function verifyRegistration() {
  await runRequest(async () => {
    const user = await apiRequest('/auth/register/verify', { method: 'POST', body: { challengeId: challenge.value.challengeId, code: form.value.code } });
    session.setUser(user);
    await router.push('/dashboard');
  });
}

async function startRecovery() {
  await runRequest(async () => {
    challenge.value = await apiRequest('/auth/password-reset/start', { method: 'POST', body: { phone: formatPhoneInput(form.value.phone), turnstileToken: turnstileToken.value } });
    stage.value = 'verify-reset';
    refreshTurnstile();
  });
}

async function finishRecovery() {
  await runRequest(async () => {
    await apiRequest('/auth/password-reset/finish', { method: 'POST', body: { challengeId: challenge.value.challengeId, code: form.value.code, newPassword: form.value.newPassword } });
    await router.replace({ name: 'login', query: { reset: 'done' } });
  });
}

function backToForm() {
  resetForm();
  form.value.code = '';
}
</script>
