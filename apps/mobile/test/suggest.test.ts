import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  cleanCandidate,
  SYSTEM,
  userText,
} from '../../../supabase/functions/suggest-wines/prompt.ts';

test('the sommelier sees how many of each wine are magnums', () => {
  const mag = cleanCandidate({
    id: 'v1',
    name: 'Saxum Booker',
    vintage: 2016,
    bottles: 2,
    magnums: 1,
  });
  const plain = cleanCandidate({ id: 'v2', name: 'Saxum G2', vintage: 2016, bottles: 3 });
  assert.ok(mag && plain);
  assert.equal(mag.magnums, 1);
  assert.equal(plain.magnums, 0);
  const text = userText('a magnum of Saxum', [mag, plain]);
  assert.match(text, /v1 \| Saxum Booker 2016 .*\| 2 btl incl\. 1 magnum$/m);
  assert.match(text, /v2 \| Saxum G2 2016 .*\| 3 btl$/m);
  assert.match(SYSTEM, /magnum/);
});
