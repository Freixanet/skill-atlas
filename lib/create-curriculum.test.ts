import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/orchestrator/create/route';

test('map generation uses the learner’s starting level independently of the curriculum scope', async (t) => {
  const cases = [
    {
      topic: 'Póker Texas Hold’em', returnedLevel: undefined, expectedLevel: 'Fundamentos',
      unitTitle: 'Cómo se juega una mano', blockTitle: 'Qué puedes hacer en tu turno',
    },
    {
      topic: 'Ya juego a Texas Hold’em y quiero estrategia avanzada', returnedLevel: 'Avanzado', expectedLevel: 'Avanzado',
      unitTitle: 'Qué manos jugar antes del flop', blockTitle: 'Ajustar el rango según tu posición',
    },
  ];
  const source = {
    id: 'L01', title: 'Reglas de prueba', kind: 'AUTO_IA',
    coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
  };
  for (const { topic, returnedLevel, expectedLevel, unitTitle, blockTitle } of cases) {
    const fetchMock = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const { input, tools } = JSON.parse(String(init?.body));
      const instructions = input[0].content[0].text as string;
      assert.ok(instructions.includes(topic));
      assert.match(instructions, /Carril seleccionado: C/);
      assert.match(instructions, /asume que empieza desde cero y usa «Fundamentos»/);
      assert.match(instructions, /adapta el punto de partida a lo que indica/);
      assert.match(instructions, /Revisa que el primer título se entienda sin conocer el tema/);
      assert.deepEqual(tools, [{ type: 'web_search' }]);
      return Response.json({
        status: 'completed',
        output: [{
          type: 'message',
          content: [{
            type: 'output_text',
            text: JSON.stringify({
              title: topic,
              level: returnedLevel,
              sources: [source],
              units: [{ id: 'U1', title: unitTitle, blockIds: ['B01'] }],
              blocks: [{ id: 'B01', title: blockTitle, sourceIds: ['L01'], unitId: 'U1' }],
            }),
            annotations: [{ type: 'url_citation', url: 'https://example.com/rules', title: source.title }],
          }],
        }],
      });
    });
    try {
      const response = await POST(new NextRequest('http://127.0.0.1/api/orchestrator/create', {
        method: 'POST',
        headers: { Authorization: 'OpenAI mock-openai-key', 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic }),
      }));
      assert.equal(response.status, 200);
      assert.equal(fetchMock.mock.callCount(), 1);
      const { curriculum } = await response.json();
      assert.equal(curriculum.lane, 'C');
      assert.equal(curriculum.level, expectedLevel);
      assert.equal(curriculum.units[0].title, unitTitle);
      assert.deepEqual(curriculum.units[0].prerequisites, []);
      assert.equal(curriculum.blocks[0].title, blockTitle);
      assert.equal(curriculum.verificationCitations[0].uri, 'https://example.com/rules');
    } finally {
      fetchMock.mock.restore();
    }
  }
});
