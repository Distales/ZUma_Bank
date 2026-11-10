const REQUEST_LIFETIME_MS = 24 * 60 * 60 * 1000;
const APPROVALS_REQUIRED = 2;

class ApprovalPolicyError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// Timestamps are milliseconds since the epoch, supplied by the server.
export function getStatus(request, now) {
  if (request.status === 'pending' && now >= request.createdAt + REQUEST_LIFETIME_MS) {
    return 'expired';
  }
  return request.status;
}

export function decide(request, actor, decision, now) {
  if (actor.role !== 'admin') throw new ApprovalPolicyError('FORBIDDEN');

  const status = getStatus(request, now);
  if (status === 'expired') throw new ApprovalPolicyError('EXPIRED');
  if (status !== 'pending') throw new ApprovalPolicyError('NOT_PENDING');
  if (request.initiatorId === actor.id) throw new ApprovalPolicyError('SELF_REVIEW');
  if (request.decisions.some(({ reviewerId }) => reviewerId === actor.id)) {
    throw new ApprovalPolicyError('ALREADY_REVIEWED');
  }

  const record = { reviewerId: actor.id, type: decision.type, decidedAt: now };
  if (decision.type === 'reject') {
    if (typeof decision.reason !== 'string' || !decision.reason.trim()) {
      throw new ApprovalPolicyError('REASON_REQUIRED');
    }
    record.reason = decision.reason.trim();
    return { ...request, status: 'rejected', decisions: [...request.decisions, record] };
  }
  if (decision.type !== 'approve') throw new ApprovalPolicyError('INVALID_DECISION');

  const decisions = [...request.decisions, record];
  const approvals = decisions.filter(({ type }) => type === 'approve').length;
  return {
    ...request,
    decisions,
    status: approvals === APPROVALS_REQUIRED ? 'ready' : 'pending',
  };
}

// Call after the protected action succeeds, inside the same database transaction.
export function markExecuted(request, now) {
  if (request.status !== 'ready') throw new ApprovalPolicyError('NOT_READY');
  return { ...request, status: 'executed', executedAt: now };
}
