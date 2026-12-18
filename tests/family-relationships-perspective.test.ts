import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveKinshipForChain } from '../src/lib/family-relationships.ts';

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
