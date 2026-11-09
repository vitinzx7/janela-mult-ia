import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimarTokens } from '../src/nucleo/custo';

test('estimarTokens arredonda pra cima (~4 caracteres por token)', () => {
  assert.equal(estimarTokens(''), 0);
  assert.equal(estimarTokens('abc'), 1);
  assert.equal(estimarTokens('abcd'), 1);
  assert.equal(estimarTokens('abcde'), 2);
});
