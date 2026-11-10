import assert from 'node:assert/strict';
import test from 'node:test';
import { decide, getStatus, markExecuted } from '../server/admin/approval-policy.mjs';

const start = Date.UTC(2026, 10, 10);
const expires = start + 24 * 60 * 60 * 1000;
const request = { initiatorId: 'a', createdAt: start, status: 'pending', decisions: [] };

const actor = (id, role = 'admin') => ({ id, role });
const approve = { type: 'approve' };
const reject = { type: 'reject', reason: 'Неверная сумма' };

test('two different reviewers make the request ready for execution', () => {
  const first = decide(request, actor('b'), approve, start);
  assert.equal(first.status, 'pending');
  const second = decide(first, actor('c'), approve, start + 1);
  assert.equal(second.status, 'ready');
  assert.deepEqual(second.decisions.map(({ reviewerId }) => reviewerId), ['b', 'c']);
  assert.deepEqual(request.decisions, []);
});

test('the initiator, duplicate reviewer and non-admin cannot vote', () => {
  assert.throws(() => decide(request, actor('a'), approve, start), { code: 'SELF_REVIEW' });
  assert.throws(() => decide(request, actor('b', 'client'), approve, start), { code: 'FORBIDDEN' });
  const first = decide(request, actor('b'), approve, start);
  assert.throws(() => decide(first, actor('b'), reject, start), { code: 'ALREADY_REVIEWED' });
});

test('one rejection with a reason closes the request', () => {
  const first = decide(request, actor('b'), approve, start);
  assert.throws(() => decide(first, actor('c'), { type: 'reject', reason: ' ' }, start), { code: 'REASON_REQUIRED' });
  const rejected = decide(first, actor('c'), reject, start);
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.decisions[1].reason, reject.reason);
  assert.throws(() => decide(rejected, actor('d'), approve, start), { code: 'NOT_PENDING' });
});

test('the request expires at exactly 24 hours', () => {
  const first = decide(request, actor('b'), approve, start);
  assert.equal(getStatus(first, expires - 1), 'pending');
  assert.equal(getStatus(first, expires), 'expired');
  assert.throws(() => decide(first, actor('c'), approve, expires), { code: 'EXPIRED' });
});

test('execution requires two approvals and cannot be recorded twice', () => {
  const first = decide(request, actor('b'), approve, start);
  assert.throws(() => markExecuted(first, start), { code: 'NOT_READY' });
  const ready = decide(first, actor('c'), approve, start);
  assert.throws(() => decide(ready, actor('d'), approve, start), { code: 'NOT_PENDING' });
  const executed = markExecuted(ready, start);
  assert.equal(executed.status, 'executed');
  assert.equal(getStatus(executed, expires), 'executed');
  assert.throws(() => markExecuted(executed, start), { code: 'NOT_READY' });
});

test('unknown decision type cannot advance a request', () => {
  assert.throws(() => decide(request, actor('b'), { type: 'other' }, start), { code: 'INVALID_DECISION' });
});
