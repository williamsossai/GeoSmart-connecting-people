import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveKinshipForChain, resolveSharedBranchPerspective } from '../src/lib/family-relationships.ts';

test('the same parent-child link reads as son from the parent perspective', () => {
  assert.equal(resolveKinshipForChain(['child'], 'male').displayLabel, 'Son');
});

test('the reciprocal parent-child link reads as father from the child perspective', () => {
  assert.equal(resolveKinshipForChain(['parent'], 'male').displayLabel, 'Father');
});

test('two parent links resolve to grandparent', () => {
  assert.equal(resolveKinshipForChain(['parent', 'parent'], 'male').displayLabel, 'Grandfather');
});

test('a parent sibling resolves to an aunt or uncle', () => {
  assert.equal(resolveKinshipForChain(['parent', 'sibling'], 'male').displayLabel, 'Uncle');
  assert.equal(resolveKinshipForChain(['parent', 'sibling'], 'female').displayLabel, 'Aunt');
});

test('shared branch labels are recalculated from the invited child perspective', () => {
  const perspective = resolveSharedBranchPerspective(
    [
      {
        numericId: 100,
        linkedUid: 'samson-uid',
        relationshipType: 'child',
        anchorPersonNumericId: 0,
        gender: 'male',
      },
      {
        numericId: 200,
        linkedUid: '',
        relationshipType: 'parent',
        anchorPersonNumericId: 0,
        gender: 'male',
      },
      {
        numericId: 201,
        linkedUid: '',
        relationshipType: 'parent',
        anchorPersonNumericId: 0,
        gender: 'female',
      },
      {
        numericId: 300,
        linkedUid: '',
        relationshipType: 'sibling',
        anchorPersonNumericId: 0,
        gender: 'male',
      },
    ],
    'samson-uid',
    'male',
  );

  assert.ok(perspective);
  assert.equal(perspective.ownerRelationship.relationshipLabel, 'Father');
  assert.equal(perspective.members.get(200)?.relationshipLabel, 'Grandfather');
  assert.equal(perspective.members.get(201)?.relationshipLabel, 'Grandmother');
  assert.equal(perspective.members.get(300)?.relationshipLabel, 'Uncle');
});

test('shared branch perspective is not guessed when the viewer is not linked to a member', () => {
  const perspective = resolveSharedBranchPerspective(
    [{ numericId: 100, linkedUid: '', relationshipType: 'child', gender: 'male' }],
    'unknown-viewer',
    'male',
  );
  assert.equal(perspective, null);
});
