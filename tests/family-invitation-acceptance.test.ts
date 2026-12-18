import assert from 'node:assert/strict';
import test from 'node:test';
import { isInvitationAcceptedBy } from '../src/lib/family-invitation-acceptance.ts';

test('same recipient retry is treated as already accepted', () => {
  assert.equal(isInvitationAcceptedBy({ status: 'accepted', acceptedByUid: 'samson-uid' }, 'samson-uid'), true);
});

test('a different user cannot treat another recipient acceptance as their own', () => {
  assert.equal(isInvitationAcceptedBy({ status: 'accepted', acceptedByUid: 'samson-uid' }, 'other-uid'), false);
});

test('pending invitations are not classified as already accepted', () => {
  assert.equal(isInvitationAcceptedBy({ status: 'pending', acceptedByUid: '' }, 'samson-uid'), false);
});

test('accepted invitation without a recipient UID is not idempotent success', () => {
  assert.equal(isInvitationAcceptedBy({ status: 'accepted' }, 'samson-uid'), false);
});
