import { ServiceError } from '../auth-service.mjs';

export function createRecipientController(recipients) {
  return {
    list: async (req, res) => {
      if (Object.keys(req.query).some((key) => !['limit', 'cursor'].includes(key))) {
        throw new ServiceError('VALIDATION_FAILED', 422);
      }
      const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
      res.json(await recipients.list(req.user.id, { limit, cursor: req.query.cursor }));
    },
    get: async (req, res) => {
      res.json(await recipients.get(req.user.id, req.params.recipientId));
    },
    create: async (req, res) => {
      res.status(201).json(await recipients.create(req.user.id, req.body));
    },
    update: async (req, res) => {
      res.json(await recipients.update(req.user.id, req.params.recipientId, req.body));
    },
    remove: async (req, res) => {
      await recipients.remove(req.user.id, req.params.recipientId);
      res.status(204).end();
    },
  };
}
