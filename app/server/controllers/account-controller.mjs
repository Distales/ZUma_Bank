import { ServiceError } from '../auth-service.mjs';

export function createAccountController(accounts) {
  return {
    list: async (req, res) => {
      if (Object.keys(req.query).some((key) => !['limit', 'cursor'].includes(key))) throw new ServiceError('VALIDATION_FAILED', 422);
      const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
      res.json(await accounts.list(req.user.id, { limit, cursor: req.query.cursor }));
    },
    open: async (req, res) => {
      if (req.body !== undefined) throw new ServiceError('VALIDATION_FAILED', 422);
      res.status(201).json(await accounts.open(req.user.id, req.get('Idempotency-Key')));
    },
    setPrimary: async (req, res) => res.json(await accounts.setPrimary(req.user.id, req.params.accountId)),
    summary: async (req, res) => {
      if (Object.keys(req.query).some((key) => key !== 'cursor') || (req.query.cursor !== undefined && typeof req.query.cursor !== 'string')) throw new ServiceError('VALIDATION_FAILED', 422);
      const result = await accounts.list(req.user.id, { cursor: req.query.cursor });
      res.render('account-summary', { user: req.user, accounts: result.items, nextCursor: result.nextCursor });
    },
  };
}
