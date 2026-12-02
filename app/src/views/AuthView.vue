<template>
  <div class="entry-page">
    <SiteHeader />
    <main id="main-content" class="entry-layout">
      <aside class="entry-rail">
        <PhLeaf :size="25" weight="duotone" aria-hidden="true" />
        <span>{{ t('brand.school') }}</span>
      </aside>

      <section class="entry-panel" aria-labelledby="entry-title">
        <header class="entry-heading">
          <p v-if="mode !== 'login'" class="entry-step">{{ copy.step(step, mode === 'register' ? 3 : 2) }}</p>
          <h1 ref="heading" id="entry-title" tabindex="-1">{{ title }}</h1>
          <p v-if="mode === 'register' && stage === 'form'" class="entry-intro">{{ t('auth.registerText') }}</p>
          <p v-if="mode === 'recover' && stage === 'form'" class="entry-intro">{{ t('auth.recoverText') }}</p>
        </header>

        <InlineAlert :message="errorMessage" />
        <InlineAlert v-if="mode === 'login' && route.query.reset === 'done'" tone="success" :message="copy.resetDone" />

        <form
          :key="formKey"
          class="entry-form"
          :aria-busy="busy"
          @submit.prevent="submit"
        >
          <template v-if="mode === 'login'">
            <label class="entry-field" for="identifier">
              <span>{{ t('fields.identifier') }}</span>
              <input id="identifier" v-model.trim="form.identifier" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required />
            </label>
            <AuthPassword v-model="form.password" id="password" :label="t('fields.password')" autocomplete="current-password">
              <template #action>
                <RouterLink class="entry-link entry-link--minor" to="/recover">{{ t('auth.forgot') }}</RouterLink>
              </template>
            </AuthPassword>
          </template>

          <template v-else-if="stage === 'form'">
            <label class="entry-field" for="phone">
              <span>{{ t('fields.phone') }}</span>
              <input id="phone" v-model.trim="form.phone" name="tel" type="tel" autocomplete="tel" placeholder="+7 (700) 000 00 00" required @blur="normalizePhoneField" />
            </label>
            <template v-if="mode === 'register'">
              <AuthPassword v-model="form.password" id="password" :label="t('fields.password')" :placeholder="copy.passwordHint" />
              <AuthPassword
                v-model="form.repeatPassword"
                id="repeat-password"
                :label="t('fields.repeatPassword')"
                :described-by="passwordMismatch ? 'password-mismatch' : ''"
              />
              <p v-if="passwordMismatch" class="entry-form__error" id="password-mismatch">{{ t('errors.PASSWORDS_DO_NOT_MATCH') }}</p>
            </template>
          </template>

          <template v-else-if="stage === 'identity'">
            <div class="entry-names">
              <label class="entry-field" for="first-name">
                <span>{{ t('fields.firstName') }}</span>
                <input id="first-name" v-model.trim="form.firstName" name="given-name" autocomplete="given-name" maxlength="80" required />
              </label>
              <label class="entry-field" for="last-name">
                <span>{{ t('fields.lastName') }}</span>
                <input id="last-name" v-model.trim="form.lastName" name="family-name" autocomplete="family-name" maxlength="80" required />
              </label>
            </div>
            <label class="entry-field" for="username">
              <span>{{ t('fields.username') }}</span>
              <input id="username" v-model.trim="form.username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" pattern="[A-Za-z0-9_]{3,64}" maxlength="64" required aria-describedby="username-hint" />
              <small id="username-hint">{{ copy.usernameRule }}</small>
            </label>
          </template>

          <template v-else>
            <div v-if="challenge?.demoCode" class="entry-demo" role="status">
              <div>
                <span>{{ t('auth.demoCode') }}</span>
                <strong>{{ challenge.demoCode }}</strong>
              </div>
              <span v-if="expiryText">{{ expiryText }}</span>
            </div>
            <p class="entry-intro">{{ t('auth.demoNotice') }}</p>
            <label class="entry-field" for="code">
              <span>{{ t('fields.code') }}</span>
              <input id="code" v-model.trim="form.code" name="code" class="entry-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" placeholder="000000" required />
            </label>
            <AuthPassword v-if="mode === 'recover'" v-model="form.newPassword" id="new-password" :label="t('fields.newPassword')" :placeholder="copy.passwordHint" />
          </template>

          <TurnstileWidget v-if="needsTurnstile" :key="turnstileVersion" v-model="turnstileToken" />

          <button class="button button--primary entry-submit" type="submit" :disabled="busy || (needsTurnstile && !turnstileToken)">
            <span>{{ busy ? t('common.loading') : submitText }}</span>
            <PhArrowRight aria-hidden="true" :size="21" />
          </button>
        </form>

        <footer class="entry-links">
          <button v-if="stage !== 'form'" class="entry-link entry-back" type="button" :disabled="busy" @click="goBack">
            <PhArrowLeft :size="15" aria-hidden="true" /> {{ t('common.back') }}
          </button>
          <p v-else-if="mode === 'login'">
            {{ copy.noAccount }} <RouterLink class="entry-link" to="/register">{{ t('auth.register') }}</RouterLink>
          </p>
          <p v-else-if="mode === 'register'">
            {{ copy.hasAccount }} <RouterLink class="entry-link" to="/login">{{ t('auth.login') }}</RouterLink>
          </p>
          <RouterLink v-else class="entry-link entry-back" to="/login"><PhArrowLeft :size="15" aria-hidden="true" />{{ copy.backToLogin }}</RouterLink>
        </footer>
      </section>
      <p class="entry-caption">{{ t('brand.promise') }}</p>
    </main>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { PhArrowLeft, PhArrowRight, PhLeaf } from '@phosphor-icons/vue';
import AuthPassword from '../components/AuthPassword.vue';
import SiteHeader from '../components/SiteHeader.vue';
import InlineAlert from '../components/InlineAlert.vue';
import TurnstileWidget from '../components/TurnstileWidget.vue';
import { apiRequest, apiErrorCode } from '../api.js';
import { session } from '../state/session.js';
import { useI18n } from '../i18n/index.js';
import { authCopy } from '../i18n/auth-copy.js';
import '../styles/auth.css';

const props = defineProps({ mode: { type: String, default: 'login' } });
const mode = computed(() => props.mode);
const { t, locale } = useI18n();
const copy = computed(() => authCopy[locale.value] || authCopy.ru);
const route = useRoute();
const router = useRouter();
const heading = ref(null);
const stage = ref('form');
const busy = ref(false);
const errorCode = ref('');
const challenge = ref(null);
const turnstileVersion = ref(0);
const turnstileToken = ref('');
const form = ref(emptyForm());
let requestVersion = 0;

const formKey = computed(() => mode.value + '-' + stage.value);
const passwordMismatch = computed(() => Boolean(form.value.repeatPassword) && form.value.password !== form.value.repeatPassword);
const needsTurnstile = computed(() => stage.value === 'identity' || (mode.value === 'recover' && stage.value === 'form'));
const step = computed(() => stage.value === 'form' ? 1 : stage.value === 'verify' && mode.value === 'register' ? 3 : 2);
const title = computed(() => {
  if (stage.value === 'verify') return mode.value === 'register' ? copy.value.verify : copy.value.reset;
  return copy.value[stage.value === 'identity' ? 'identity' : mode.value];
});
const submitText = computed(() => {
  if (mode.value === 'login') return copy.value.loginAction;
  if (stage.value === 'verify') return t(mode.value === 'register' ? 'auth.verify' : 'auth.finishReset');
  if (stage.value === 'identity') return t('auth.register');
  return t(mode.value === 'register' ? 'common.continue' : 'auth.sendCode');
});
const errorMessage = computed(() => {
  if (errorCode.value === 'PASSWORD_LENGTH') return copy.value.passwordRule;
  if (errorCode.value === 'INVALID_PHONE') return copy.value.phoneRule;
  return errorCode.value ? t('errors.' + errorCode.value) : '';
});
const expiryText = computed(() => {
  if (!challenge.value?.expiresAt) return '';
  const time = new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit' }).format(new Date(challenge.value.expiresAt));
  return t('auth.expires', { time });
});

function emptyForm() {
  return { firstName: '', lastName: '', username: '', phone: '', identifier: '', password: '', repeatPassword: '', newPassword: '', code: '' };
}

watch(mode, () => {
  requestVersion += 1;
  busy.value = false;
  form.value = emptyForm();
  moveTo('form');
});
onBeforeUnmount(() => { requestVersion += 1; });

function moveTo(nextStage) {
  stage.value = nextStage;
  errorCode.value = '';
  turnstileToken.value = '';
  form.value.code = '';
  if (nextStage !== 'verify') challenge.value = null;
  nextTick(() => heading.value?.focus());
}

function goBack() {
  moveTo(mode.value === 'register' && stage.value === 'verify' ? 'identity' : 'form');
}

function normalizePhoneField() {
  const value = form.value.phone;
  if (!/^[+\d\s()-]+$/.test(value)) return;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 10) form.value.phone = '+7' + digits;
  if (digits.length === 11 && /^[78]/.test(digits)) form.value.phone = '+7' + digits.slice(1);
}

function validPassword(value) {
  return Array.from(value).length >= 8 && new TextEncoder().encode(value).length <= 72;
}

function validateFields() {
  if (mode.value !== 'login' && stage.value === 'form') {
    normalizePhoneField();
    if (!/^\+7[067]\d{9}$/.test(form.value.phone)) {
      document.getElementById('phone')?.focus();
      errorCode.value = 'INVALID_PHONE';
      return false;
    }
  }
  const setsPassword = mode.value === 'register' && stage.value === 'form';
  const resetsPassword = mode.value === 'recover' && stage.value === 'verify';
  if ((setsPassword || resetsPassword) && !validPassword(setsPassword ? form.value.password : form.value.newPassword)) {
    document.getElementById(resetsPassword ? 'new-password' : 'password')?.focus();
    errorCode.value = 'PASSWORD_LENGTH';
    return false;
  }
  if (setsPassword && passwordMismatch.value) {
    document.getElementById('repeat-password')?.focus();
    return false;
  }
  return true;
}

async function submit() {
  if (busy.value) return;
  errorCode.value = '';
  if (!validateFields()) return;
  if (mode.value === 'register' && stage.value === 'form') {
    moveTo('identity');
    return;
  }
  if (needsTurnstile.value && !turnstileToken.value) return;
  const version = ++requestVersion;
  busy.value = true;
  try {
    if (mode.value === 'login') {
      const user = await apiRequest('/auth/login', {
        method: 'POST', body: { identifier: form.value.identifier, password: form.value.password },
      });
      if (version !== requestVersion) return;
      session.setUser(user);
      const next = route.query.next;
      await router.push(typeof next === 'string' && /^\/(?!\/)/.test(next) ? next : '/dashboard');
    } else if (stage.value === 'verify') {
      const body = { challengeId: challenge.value.challengeId, code: form.value.code };
      if (mode.value === 'register') {
        const user = await apiRequest('/auth/register/verify', { method: 'POST', body });
        if (version !== requestVersion) return;
        session.setUser(user);
        await router.push('/dashboard');
      } else {
        await apiRequest('/auth/password-reset/finish', { method: 'POST', body: { ...body, newPassword: form.value.newPassword } });
        if (version === requestVersion) await router.replace({ name: 'login', query: { reset: 'done' } });
      }
    } else {
      const registering = mode.value === 'register';
      const { phone, firstName, lastName, username, password } = form.value;
      const payload = await apiRequest(registering ? '/auth/register/start' : '/auth/password-reset/start', {
        method: 'POST',
        body: { phone, turnstileToken: turnstileToken.value, ...(registering ? { firstName, lastName, username, password } : {}) },
      });
      if (version !== requestVersion) return;
      challenge.value = payload;
      moveTo('verify');
    }
  } catch (error) {
    if (version !== requestVersion) return;
    errorCode.value = apiErrorCode(error);
    if (needsTurnstile.value) {
      turnstileToken.value = '';
      turnstileVersion.value += 1;
    }
  } finally {
    if (version === requestVersion) busy.value = false;
  }
}
</script>
