import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  cleanHistory as cleanCellarHistory,
  contextText,
} from '../../../supabase/functions/ask-cellar/cellar.ts';
import {
  cleanHistory,
  cleanSuggestion,
  SUGGESTION_SCHEMA,
  userText,
} from '../../../supabase/functions/suggest-wines/prompt.ts';
import { conversationAsk, conversationPicks } from '../src/logic/conversation.ts';
import { parseAsk, type Ask, type Pick } from '../src/logic/tonight.ts';

test('a follow-up keeps the wine, the size and the dish from earlier questions', () => {
  const lamb = conversationAsk(['A magnum of Saxum', 'Which is best with lamb?']);
  assert.deepEqual(lamb.words, ['saxum']);
  assert.equal(lamb.magnum, true);
  assert.equal(lamb.foods[0]?.dish, 'lamb');

  const white = conversationAsk([
    'A magnum of Saxum',
    'Which is best with lamb?',
    'What about a white instead?',
  ]);
  assert.equal(white.colour, 'white');
  assert.deepEqual(white.words, [], 'a new colour drops the Saxum name');
  assert.equal(white.magnum, true);
  assert.equal(white.foods[0]?.dish, 'lamb');
});

test('follow-up words are not taken as wine names', () => {
  assert.deepEqual(parseAsk('tell me more about the second one').words, []);
  assert.deepEqual(parseAsk('narrow these down').words, []);
});

test('a single question reads the same as before', () => {
  assert.deepEqual(conversationAsk(['lamb chops']), parseAsk('lamb chops'));
});

function pick(id: string, excluded = false): Pick {
  return { item: { vintageId: id }, ready: { excluded } } as unknown as Pick;
}

test('follow-up bottles: earlier picks first, then the conversation, then the latest ask', () => {
  const seen: Ask[] = [];
  const run = (a: Ask) => {
    seen.push(a);
    if (!a.words.length && !a.foods.length && !a.colour) return [pick('a'), pick('b'), pick('x')];
    if (a.colour === 'white') return [pick('w1'), pick('w2')];
    return [pick('c1'), pick('a'), pick('young', true)];
  };
  const ids = conversationPicks({
    questions: ['Saxum with lamb', 'a white instead'],
    earlierIds: ['b', 'a'],
    run,
    limit: 60,
  }).map((p) => p.item.vintageId);
  assert.deepEqual(ids, ['b', 'a', 'w1', 'w2']);
  assert.equal(seen.length, 3);
});

test('the sommelier is told about earlier turns', () => {
  const history = cleanHistory([
    {
      question: 'A magnum of Saxum',
      answer: 'Four are ready.',
      picks: ['v1 | 2015 Saxum Paderewski'],
    },
    { question: '' },
    'junk',
  ]);
  assert.equal(history.length, 1);
  const text = userText('Which is best with lamb?', [], undefined, history);
  assert.match(text, /They asked: A magnum of Saxum/);
  assert.match(text, /v1 \| 2015 Saxum Paderewski/);
  assert.match(text, /Their follow-up: Which is best with lamb\?/);
  assert.match(userText('lamb', []), /^Tonight's ask: lamb/);
  assert.equal(
    cleanHistory(Array.from({ length: 9 }, (_, i) => ({ question: `q${i}` }))).length,
    5,
  );
});

test('the sommelier can reply in words as well as picks', () => {
  assert.ok((SUGGESTION_SCHEMA.required as readonly string[]).includes('answer'));
  const s = cleanSuggestion({ picks: [], note: null, answer: ' Go with the Paderewski. ' }, []);
  assert.equal(s?.answer, 'Go with the Paderewski.');
});

test('Cellar questions carry the conversation too', () => {
  const history = cleanCellarHistory([{ question: 'How many Bordeaux in Paris?', answer: '42.' }]);
  const text = contextText({
    question: 'And in LA?',
    cellars: ['Paris', 'LA'],
    lookingAt: null,
    year: 2026,
    history,
  });
  assert.match(text, /They asked: How many Bordeaux in Paris\?\nYou answered: 42\./);
  assert.match(text, /Follow-up question: And in LA\?/);
  assert.match(
    contextText({ question: 'Hi', cellars: [], lookingAt: null, year: 2026 }),
    /\nQuestion: Hi$/,
  );
});
