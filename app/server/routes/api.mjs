import express from 'express';

export function createApiRouter({ auth, accounts, validate, rateLimit, turnstile, session, clientOnly }) {
  const api = express.Router();
  api.post('/auth/register/start', rateLimit, validate('RegisterInput'), turnstile, auth.startRegistration);
  api.post('/auth/register/verify', rateLimit, validate('VerifyCodeInput'), auth.verifyRegistration);
  api.post('/auth/login', rateLimit, validate('LoginInput'), auth.login);
  api.post('/auth/logout', session, auth.logout);
  api.post('/auth/password-reset/start', rateLimit, validate('ResetStartInput'), turnstile, auth.startReset);
  api.post('/auth/password-reset/finish', rateLimit, validate('ResetFinishInput'), auth.finishReset);
  api.get('/me', session, auth.me);
  api.get('/accounts', session, clientOnly, accounts.list);
  api.post('/accounts', session, clientOnly, accounts.open);
  api.put('/accounts/:accountId/primary', session, clientOnly, accounts.setPrimary);
  return api;
}
