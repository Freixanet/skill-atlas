import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/orchestrator/create/route';

const sourceUrl = 'https://example.com/poker/rules';
const secondUrl = 'https://example.com/poker/applied-research';
const primary = {
  id: 'L01', title: 'Reglas de Texas Hold’em', authorYear: 'Entidad de prueba (2025)', kind: 'AUTO_IA',
  scopeNote: 'Reglas de reparto y turnos de una mano', unitIds: ['U1'], url: sourceUrl, evidenceUrl: sourceUrl,
};
const block = {
  id: 'B01', title: 'Qué puedes hacer en tu turno', unitId: 'U1', sourceIds: ['L01'],
  sourceAnchors: [{ sourceId: 'L01', section: 'Regla 3' }], competencies: 'Identificar acciones con una mano de ejemplo', axis: 'Académico',
};
const baseMap = {
  title: 'Póker Texas Hold’em', epistemicBoundaryNote: 'Las reglas y las heurísticas de juego tienen fuentes diferentes.',
  units: [{ id: 'U1', title: 'Cómo se juega una mano', summary: 'Sigue una mano completa', blockIds: ['B01'], prerequisites: [], deliverable: 'Describe una ronda con ejemplos' }],
  blocks: [block], sources: [primary],
};
const firstWave = { findings: ['academico', 'profesional', 'frontera'].map(area => ({ area, finding: 'Referencia de prueba identificada', evidenceUrl: sourceUrl })) };
const secondWave = {
  ...baseMap, academicAxis: 'Catálogo EXP101', eliteAxis: 'Referencia profesional', frontierAxis: 'Investigación aplicada', projectContext: 'Explicar una mano',
  findings: ['destreza', 'contra-canon', 'investigacion', 'comercializacion'].map(area => ({ area, finding: 'Revisión documentada', evidenceUrl: secondUrl })),
  dimensions: Array.from({ length: 7 }, (_, index) => ({ dimension: index + 1, blockIds: ['B01'] })),
};

function ask(topic: string, explicitLane?: string) {
  return POST(new NextRequest('http://127.0.0.1/api/orchestrator/create', {
    method: 'POST', headers: { Authorization: 'OpenAI mock-openai-key', 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, explicitLane }),
  }));
}

function answer(value: object, url = sourceUrl) {
  return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
    type: 'output_text', text: JSON.stringify(value), annotations: [{ type: 'url_citation', url, title: primary.title }],
  }] }] });
}

test('Carril C preserves both research waves, dimensions, and the learner’s starting level', async t => {
  for (const [topic, level] of [['Póker Texas Hold’em', 'Fundamentos'], ['Ya juego a Texas Hold’em y quiero estrategia avanzada', 'Avanzado']]) {
    let calls = 0;
    const mocked = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const { input, tools } = JSON.parse(String(init?.body));
      const prompt = input[0].content[0].text;
      assert.ok(prompt.includes(topic));
      assert.deepEqual(tools, [{ type: 'web_search' }]);
      if (++calls === 1) {
        assert.match(prompt, /OLEADA 1/);
        return answer(firstWave);
      }
      assert.match(prompt, /OLEADA 2/);
      assert.match(prompt, /Empieza desde cero/);
      assert.ok(prompt.includes(sourceUrl));
      return answer({ ...secondWave, ...(level === 'Avanzado' ? { level } : {}) }, secondUrl);
    });
    try {
      const response = await ask(topic);
      assert.equal(response.status, 200);
      const { curriculum } = await response.json();
      assert.equal(calls, 2);
      assert.equal(curriculum.lane, 'C');
      assert.equal(curriculum.level, level);
      assert.equal(curriculum.units[0].title, baseMap.units[0].title);
      assert.equal(curriculum.blocks[0].sourceAnchors[0].section, 'Regla 3');
      assert.equal(curriculum.research.waves.length, 2);
      assert.equal(curriculum.research.dimensions.length, 7);
      assert.deepEqual(curriculum.verificationCitations.map(({ uri }: { uri: string }) => uri), [sourceUrl, secondUrl]);
    } finally { mocked.mock.restore(); }
  }
});

test('generation refuses bare maps, missing references, unrelated evidence, cycles, and autopilot markers', async t => {
  let responseFromModel: object = {};
  const mocked = t.mock.method(globalThis, 'fetch', async () => answer(responseFromModel));
  try {
    assert.equal((await ask('póker', 'A')).status, 502);
    responseFromModel = { ...baseMap, blocks: [{ ...block, sourceIds: ['L02'] }] };
    assert.equal((await ask('póker', 'A')).status, 400);
    responseFromModel = { ...baseMap, sources: [{ ...primary, title: 'Estrategia de ajedrez', url: 'https://example.com/chess/rules' }] };
    assert.equal((await ask('póker', 'A')).status, 502);
    responseFromModel = { ...baseMap, units: [{ ...baseMap.units[0], prerequisites: ['U1'] }] };
    assert.equal((await ask('póker', 'A')).status, 400);
    assert.equal((await ask('[AUTOPILOTO: CONTINUAR ESTUDIO]')).status, 400);
    assert.equal(mocked.mock.callCount(), 4);
  } finally { mocked.mock.restore(); }
});

test('Carriles A and B have an enforceable scope and a short estimate', async t => {
  let responseFromModel: object = baseMap;
  const mocked = t.mock.method(globalThis, 'fetch', async () => answer(responseFromModel));
  try {
    const micro = await ask('Qué es una ciega');
    assert.equal(micro.status, 200);
    assert.equal((await micro.json()).curriculum.estimatedDuration, '2–5 minutos');
    assert.equal((await ask('Un tema de tamaño medio', 'B')).status, 502);
    responseFromModel = { ...baseMap, units: [{ ...baseMap.units[0], blockIds: ['B01', 'B02', 'B03'] }], blocks: [block, { ...block, id: 'B02' }, { ...block, id: 'B03' }] };
    const medium = await ask('Un tema de tamaño medio', 'B');
    assert.equal(medium.status, 200);
    assert.equal((await medium.json()).curriculum.estimatedDuration, '15–30 minutos');
  } finally { mocked.mock.restore(); }
});
