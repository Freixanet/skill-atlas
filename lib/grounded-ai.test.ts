import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAiError, generateGroundedContent } from './grounded-ai';

const prompt = 'Busca fuentes sobre álgebra lineal.';
const fixture = { title: 'Álgebra lineal' };
const citation = { url: 'https://ocw.mit.edu/', title: 'MIT OpenCourseWare' };

test('OpenAI sends the selected key, web search and inline PDFs to Responses', async (t) => {
  const mocked = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer mock-openai-key');
    assert.equal(init?.redirect, 'error');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'gpt-6.2-sol');
    assert.equal(body.store, false);
    assert.deepEqual(body.tools, [{ type: 'web_search' }]);
    assert.equal(body.input[0].content[0].file_data, 'data:application/pdf;base64,JVBERg==');
    return Response.json({
      status: 'completed',
      output: [{
        type: 'message',
        content: [{
          type: 'output_text',
          text: JSON.stringify(fixture),
          annotations: [{ type: 'url_citation', ...citation }, { type: 'url_citation', url: 'javascript:alert(1)' }],
        }],
      }],
    });
  });
  const result = await generateGroundedContent('OpenAI mock-openai-key', [
    { inlineData: { mimeType: 'application/pdf', data: 'JVBERg==' } },
    { text: prompt },
  ], 'Devuelve JSON.');
  assert.equal(mocked.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(result.text), fixture);
  assert.deepEqual(result.citations, [{ uri: citation.url, title: citation.title }]);
});

test('Claude sends only the selected key and resumes a paused web search', async (t) => {
  const paused = {
    type: 'web_search_tool_result',
    content: [{ type: 'web_search_result', ...citation, encrypted_content: 'opaque' }],
  };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-api-key'), 'mock-claude-key');
    assert.equal(headers.get('authorization'), null);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'claude-sonnet-5-5');
    assert.equal(body.tools[0].name, 'web_search');
    if (++calls === 1) return Response.json({ stop_reason: 'pause_turn', content: [paused] });
    assert.deepEqual(body.messages[1], { role: 'assistant', content: [paused] });
    return Response.json({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify(fixture) }],
    });
  });
  const result = await generateGroundedContent('Anthropic mock-claude-key', prompt, 'Devuelve JSON.');
  assert.equal(calls, 2);
  assert.deepEqual(JSON.parse(result.text), fixture);
  assert.deepEqual(result.citations, [{ uri: citation.url, title: citation.title }]);
});

test('malformed personal keys are rejected without reflecting credentials', async () => {
  await assert.rejects(generateGroundedContent('Gemini synthetic private value', prompt, ''), (error) => {
    const formatted = formatAiError(error);
    assert.equal(formatted.status, 400);
    assert.match(formatted.message, /avatar/);
    assert.doesNotMatch(formatted.message, /synthetic private value/);
    return true;
  });
});

test('provider rejection returns an actionable message without repeating the key', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { message: 'Rejected mock-rejected-key' },
  }, { status: 401 }));
  await assert.rejects(generateGroundedContent('OpenAI mock-rejected-key', prompt, ''), (error) => {
    const formatted = formatAiError(error);
    assert.equal(formatted.status, 403);
    assert.match(formatted.message, /OpenAI/);
    assert.doesNotMatch(formatted.message, /mock-rejected-key/);
    return true;
  });
});

test('Gemini preserves the citation link and identifies the work without fetching the redirect destination', async t => {
  const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/example';
  const canonicalUri = 'https://example.com/library/linear-algebra';
  const mocked = t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'generativelanguage.googleapis.com') {
      return Response.json({ candidates: [{
        content: { role: 'model', parts: [{ text: JSON.stringify(fixture) }] },
        groundingMetadata: { groundingChunks: [{ web: { uri: redirect, title: 'Álgebra lineal' } }] },
      }] });
    }
    assert.equal(url.href, redirect);
    assert.equal(init?.method, 'HEAD');
    assert.equal(init?.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: `${canonicalUri}?utm_source=gemini` } });
  });
  const result = await generateGroundedContent('Gemini mock-gemini-key', prompt, 'Devuelve JSON.');
  assert.equal(mocked.mock.callCount(), 2);
  assert.deepEqual(result.citations, [{ uri: redirect, canonicalUri, title: 'Álgebra lineal' }]);
});
