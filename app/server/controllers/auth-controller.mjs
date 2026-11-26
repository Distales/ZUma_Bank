import { ServiceError } from '../auth-service.mjs';

export function createAuthController({ auth, loadUser, getToken, cookieOptions }) {
  return {
    startRegistration: async (req, res) => res.json(await auth.startRegistration(req.body)),
    verifyRegistration: async (req, res) => {
      const result = await auth.verifyRegistration(req.body);
      res.cookie('zuma_session', result.token, cookieOptions).status(201).json(result.user);
    },
    login: async (req, res) => {
      const result = await auth.login(req.body);
      res.cookie('zuma_session', result.token, cookieOptions).json(result.user);
    },
    logout: async (req, res) => {
      await auth.logout(getToken(req));
      res.clearCookie('zuma_session', { httpOnly: true, sameSite: 'lax', secure: cookieOptions.secure, path: '/' }).sendStatus(204);
    },
    startReset: async (req, res) => res.json(await auth.startReset(req.body)),
    finishReset: async (req, res) => { await auth.finishReset(req.body); res.sendStatus(204); },
    me: async (req, res) => {
      if (!loadUser) return res.json(req.user);
      const user = await loadUser(req.user.id);
      if (!user || user.blocked) throw new ServiceError('SESSION_REQUIRED', 401);
      const { id, firstName, lastName, username, phone, role } = user;
      res.json({ id, firstName, lastName, username, phone, role });
    },
  };
}
