import { tr } from './lab.js';

const issue = document.querySelector('#jwt-issue');
const check = document.querySelector('#jwt-check');
const token = document.querySelector('#jwt-token');
const result = document.querySelector('#jwt-result');
let message = '';
let detail = '';

function announce(key, extra = '') {
  message = key;
  detail = extra;
  result.textContent = [tr(message), detail].filter(Boolean).join(' · ');
}
document.addEventListener('lab:locale', () => {
  if (message) announce(message, detail);
});

async function request(path, options) {
  issue.disabled = true;
  check.disabled = true;
  try {
    const response = await fetch('/api/learning/jwt/' + path, options);
    if (response.status === 401) {
      announce('accessDenied');
    } else if (!response.ok) {
      announce('accessError');
    } else {
      const data = await response.json();
      if (path === 'token') {
        token.value = data.token;
        announce('accessReady');
      } else {
        announce('accessAllowed', data.subject);
      }
    }
  } catch {
    announce('accessError');
  } finally {
    issue.disabled = false;
    check.disabled = false;
  }
}

issue.addEventListener('click', () => request('token', { method: 'POST' }));
check.addEventListener('click', () => request('profile', {
  credentials: 'omit',
  headers: token.value ? { Authorization: 'Bearer ' + token.value } : {},
}));
