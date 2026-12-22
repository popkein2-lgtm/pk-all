import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProviderOrder,
  formatConversationMessages,
  formatKnowledgeAnswer,
} from './aiProviders.ts';

test('buildProviderOrder prioritizes external keyless providers when server key is absent', () => {
  const order = buildProviderOrder('auto', false);
  assert.deepEqual(order, ['pollinations', 'llm7', 'duckduckgo']);
});

test('buildProviderOrder prioritizes open Gemma 4 & Gemini models with external fallbacks in auto mode', () => {
  const autoOrder = buildProviderOrder('auto', true);
  assert.deepEqual(autoOrder, ['gemma', 'gemini', 'pollinations', 'llm7', 'duckduckgo']);
  const geminiOrder = buildProviderOrder('gemini', true);
  assert.deepEqual(geminiOrder, ['gemini', 'gemma', 'pollinations', 'llm7', 'duckduckgo']);
});

test('buildProviderOrder respects explicit Pollinations / DuckDuckGo selection with fallbacks', () => {
  const pollOrder = buildProviderOrder('pollinations', true);
  assert.equal(pollOrder[0], 'pollinations');
  assert.ok(pollOrder.includes('gemma'));

  const ddgOrder = buildProviderOrder('duckduckgo', true);
  assert.equal(ddgOrder[0], 'duckduckgo');
  assert.ok(ddgOrder.includes('gemini'));
});

test('formatConversationMessages drops leading assistant greeting and duplicate trailing prompt', () => {
  const msgs = formatConversationMessages('Best drill beat?', [
    { role: 'assistant', text: 'Welcome to Kein AI!' },
    { role: 'user', text: 'Hi' },
    { role: 'assistant', text: 'Hello!' },
    { role: 'user', text: 'Best drill beat?' },
  ]);
  assert.equal(msgs.length, 4);
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs[1].role, 'user');
  assert.equal(msgs[1].content, 'Hi');
  assert.equal(msgs[2].role, 'assistant');
  assert.equal(msgs[3].role, 'user');
  assert.equal(msgs[3].content, 'Best drill beat?');
});

test('formatKnowledgeAnswer combines DuckDuckGo abstract and related highlights', () => {
  const answer = formatKnowledgeAnswer(
    'Kigali',
    {
      Heading: 'Kigali',
      AbstractText: 'Capital city of Rwanda.',
      RelatedTopics: [{ Text: 'Kigali Convention Centre' }],
    },
    null,
    null
  );
  assert.ok(answer);
  assert.match(answer, /Kigali: Capital city of Rwanda\./);
  assert.match(answer, /Kigali Convention Centre/);
});
