import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJsonObject,
  formatGeminiError,
  getGeminiClient,
  isQuotaOrRateLimitError,
  ORCHESTRATOR_MODEL,
} from './gemini';

test('ORCHESTRATOR_MODEL uses cost-effective Gemini 4 Hydrogen without silent downgrade', () => {
  assert.equal(ORCHESTRATOR_MODEL, 'gemini-4-hydrogen');
});

test('isQuotaOrRateLimitError detects 429 and RESOURCE_EXHAUSTED errors cleanly', () => {
  const raw429 = new Error(
    '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}'
  );
  assert.equal(isQuotaOrRateLimitError(raw429), true);
  assert.equal(isQuotaOrRateLimitError({ status: 429, message: 'Too Many Requests' }), true);
  assert.equal(isQuotaOrRateLimitError(new Error('SyntaxError: unexpected token')), false);
});

test('formatGeminiError maps raw JSON quota errors to plain Spanish guidance with HTTP 429', () => {
  const raw429 = new Error(
    '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}'
  );
  const formatted = formatGeminiError(raw429);
  assert.equal(formatted.status, 429);
  assert.match(formatted.message, /cuota/i);
  assert.match(formatted.message, /avatar/);
  assert.equal(formatted.message.includes('RESOURCE_EXHAUSTED'), false);
});

test('malformed personal keys are rejected without reflecting credentials', () => {
  const header = 'Gemini synthetic private value';
  assert.throws(() => getGeminiClient(header), (error) => {
    const formatted = formatGeminiError(error);
    assert.equal(formatted.status, 400);
    assert.match(formatted.message, /avatar/);
    assert.doesNotMatch(formatted.message, /synthetic private value/);
    return true;
  });
});

test('an upstream API key rejection only returns public guidance', () => {
  const formatted = formatGeminiError(new Error('API_KEY_INVALID for synthetic-provider-key'));
  assert.equal(formatted.status, 403);
  assert.match(formatted.message, /avatar/);
  assert.doesNotMatch(formatted.message, /synthetic-provider-key/);
});

test('extractJsonObject parses fenced JSON blocks reliably', () => {
  const parsed = extractJsonObject<{ title: string }>('Aquí tienes:\n```json\n{"title":"Rust"}\n```');
  assert.equal(parsed.title, 'Rust');
});
