// Synthetic, dependency-free checks for the existing TypeScript implementation.
// JavaScript matches the project's native Node test tooling; no provider SDK runs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { referenceReadOnlyResults as project } from '../../packages/coding-agent/src/core/context-references.ts';

const text = 'synthetic result\n'.repeat(200);
function pair(id, { args = { path: 'fixture.txt' }, details = {}, tool = 'read', snapshot, isError = false } = {}) {
  return [
    { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id, name: tool, arguments: args }] },
    { role: 'toolResult', toolCallId: id, toolName: tool, content: [{ type: 'text', text }], isError,
      details: { piReadOnlySnapshot: snapshot ?? { version: 1, tool, identity: 'synthetic-fixture' }, ...details } },
  ];
}
const isReference = message => message.content[0].text.startsWith('[Unchanged');

test('references preserve originals, restore anchors and project idempotently', () => {
  const history = [...pair('a'), ...pair('b')];
  const saved = JSON.stringify(history);
  const projected = project(history);
  assert.equal(isReference(projected[1]), false);
  assert.equal(isReference(projected[3]), true);
  assert.ok(projected[1].content[0].text.endsWith(text));
  assert.equal(JSON.stringify(history), saved);
  assert.deepEqual(project(projected), projected);
  assert.equal(isReference(project(projected.slice(2))[1]), false);
});

test('query, metadata, force, errors and cache bounds cause full-result fallback', () => {
  for (const options of [
    { args: { path: 'other.txt' } }, { args: { path: 'fixture.txt', force: true } },
    { details: { changed: true } }, { isError: true },
  ]) assert.equal(isReference(project([...pair('a'), ...pair('b', options)])[3]), false);
  for (const options of [{ maxEntries: 0 }, { maxBytes: 1 }, { minBytes: 999999 }]) {
    const history = [...pair('a'), ...pair('b')];
    assert.deepEqual(project(history, options), history);
  }
});

test('exact partial grep results retain notices and observed-result wording', () => {
  const options = { tool: 'grep', details: { matchLimitReached: 20 },
    snapshot: { version: 2, tool: 'grep', identity: 'synthetic-root', scope: 'tool-result', partial: true } };
  const out = project([...pair('a', options), ...pair('b', options)]);
  assert.equal(isReference(out[3]), true);
  assert.match(out[1].content[0].text, /observed portion; limits\/notices retained/);
  assert.match(out[3].content[0].text, /unobserved content is not asserted unchanged/);
  assert.equal(out[3].details.matchLimitReached, 20);
  assert.equal(isReference(project([...pair('a', options), ...pair('b', {
    ...options, details: { matchLimitReached: 21 },
  })])[3]), false);
});

test('non-JSON metadata falls back without invoking an accessor', () => {
  let getterCalls = 0;
  const getter = Object.defineProperty({}, 'value', { enumerable: true, get() { getterCalls++; return 1; } });
  const cycle = {}; cycle.self = cycle;
  for (const material of [new Date(0), new Map(), NaN, Infinity, undefined, () => 1, 1n, [, 1], getter, cycle]) {
    const options = { details: { material } };
    assert.equal(isReference(project([...pair('a', options), ...pair('b', options)])[3]), false);
  }
  assert.equal(getterCalls, 0);
  const material = { values: [null, true, 1, 'λ'] };
  const options = { details: { material } };
  assert.equal(isReference(project([...pair('a', options), ...pair('b', options)])[3]), true);
});
