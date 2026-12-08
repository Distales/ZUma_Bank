import { ServiceError } from '../auth-service.mjs';

const transferKeys = ['sourceAccountId', 'target', 'amountMinor'];
const targetKeys = { phone: ['type', 'phone'], own_account: ['type', 'accountId'] };
function draft(body, allowFee = false) {
  if (
    !body ||
    Object.keys(body).some((k) => ![...transferKeys, ...(allowFee ? ['expectedFeeMinor'] : [])].includes(k)) ||
    !body.target ||
    Object.keys(body.target).some((k) => !targetKeys[body.target.type]?.includes(k))
  )
    throw new ServiceError('VALIDATION_FAILED', 422);
  return { sourceAccountId: body.sourceAccountId, target: body.target, amountMinor: body.amountMinor };
}
export function createTransferController(transfers) {
  return {
    quote: async (req, res) => res.json(await transfers.quote(req.user.id, draft(req.body))),
    create: async (req, res) => {
      const key = req.get('Idempotency-Key');
      if (!key) throw new ServiceError('VALIDATION_FAILED', 422);
      const d = draft(req.body, true);
      if (!Object.hasOwn(req.body, 'expectedFeeMinor')) throw new ServiceError('VALIDATION_FAILED', 422);
      res.status(201).json(await transfers.create(req.user.id, d, req.body.expectedFeeMinor, key));
    },
    list: async (req, res) => {
      if (Object.keys(req.query).some((k) => !['limit', 'cursor', 'accountId'].includes(k)))
        throw new ServiceError('VALIDATION_FAILED', 422);
      const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
      res.json(await transfers.list(req.user.id, { limit, cursor: req.query.cursor, accountId: req.query.accountId }));
    },
  };
}
