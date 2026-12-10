import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { NextRequest } from 'next/server';
import { POST as study } from '../app/api/orchestrator/study/route';
import { POST as exam } from '../app/api/orchestrator/exam/route';
import { generateHandoffPrompt, generateMasterMarkdown, parseMasterMarkdown, computeDagLayout, getUnitSources } from './curriculum-engine';
import { cumulativeDue, canExamine, openExamination, pruneOptionalBranch } from './learning-session';
import type { Curriculum, PrimarySource } from './types';
import { exampleExcerpt, examplePdf } from './testing/example-pdf';

const evidence = 'https://example.com/fixture/primary-source';
const professional = 'https://example.com/fixture/professional-exam';
const source = { id: 'L01', kind: 'AUTO_IA', title: 'Obra de prueba', authorYear: 'Autor (2025)', scopeNote: 'Cuatro unidades', unitIds: [], url: evidence, evidenceUrl: evidence } as const;
const exactSources = [{ ...source, unitIds: [...source.unitIds] }];
const createdAtIso = '2026-12-09T12:00:00.000Z';
const us = ['U1', 'U2', 'U3', 'U4'];
const curriculum: Curriculum = {
  id: 'audit_fixture', ownerId: 'local-user', title: 'Cuatro pasos', lane: 'C', level: 'Fundamentos',
  academicAxis: 'Programa A01', eliteAxis: 'Evaluación profesional', frontierAxis: 'Investigación reciente', projectContext: 'Proyecto de prueba',
  epistemicBoundaryNote: 'Las heurísticas y leyes se presentan por separado.', activeUnitId: 'U1', activeBlockId: 'B01', activePlane: 1,
  turnCount: 0, cumulativeAuditsCompleted: 0, debts: [], loadedPdfIds: [], sources: exactSources,
  blocks: us.map((unitId, i) => ({ id: `B0${i + 1}`, title: `Tema ${i + 1}`, competencies: 'Resolver un caso', sourceIds: ['L01'], sourceAnchors: [{ sourceId: 'L01', section: 'Capítulo 2' }], axis: 'Académico', unitId, completedPlanes: [] })),
  units: us.map((id, i) => ({ id, title: `Paso ${i + 1}`, summary: 'Caso de prueba', blockIds: [`B0${i + 1}`], prerequisites: i === 3 ? ['U2', 'U3'] : i ? ['U1'] : [], deliverable: 'Describe el resultado del proyecto', status: i ? 'pendiente' : 'en_curso' })),
  createdAtIso, updatedAtIso: createdAtIso,
};
type Handler = (request: NextRequest) => Promise<Response>;

function ask(route: Handler, params: object) {
  return route(new NextRequest('http://127.0.0.1/api/orchestrator/study', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'OpenAI mock-openai-key' }, body: JSON.stringify(params),
  }));
}
function providerResponse(data: object) {
  return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data), annotations: [
    { type: 'url_citation', url: evidence, title: source.title }, { type: 'url_citation', url: professional, title: 'Examen profesional' },
  ] }] }] });
}
function lesson(map: Curriculum, plane: number = map.activePlane, overrides: object = {}) {
  return {
    advance: false, blockId: map.activeBlockId, plane, sourceId: 'L01', section: 'Capítulo 2', evidenceUrl: evidence,
    epistemicTag: 'Consenso empírico', hook: 'Distingue qué resuelve la idea.', coreParagraphs: ['Esta es una sola idea del caso.'], concreteExample: 'Caso de prueba.',
    antiErrorVaccine: 'Comprueba el supuesto antes de usarlo.', debtControl: 'Estado revisado.', microChallenge: 'Identifica el supuesto en una frase.',
    options: ['Responde', 'Pide un ejemplo'], ...overrides,
  };
}
const blindQuestions = ['feynmanPrecision', 'unseenTransfer', 'subtleFlawDetection'].map(kind => ({ kind, prompt: `Prueba ${kind}` }));
const cumulativeQuestions = ['caso1', 'caso2'].map(kind => ({ kind, prompt: `Resuelve ${kind}` }));
const pass = { passed: true, evidence: 'La respuesta aporta una prueba concreta.' };
const rubric = { deliverableAudit: pass, feynmanPrecision: pass, unseenTransfer: pass, subtleFlawDetection: pass };

function passingFixture(t: TestContext) {
  let next: object = {};
  let prompt: string = '';
  let parts: { type: string; text?: string }[] = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const { input } = JSON.parse(String(init?.body));
    parts = input[0].content;
    prompt = parts.at(-1)?.text ?? '';
    return providerResponse(next);
  });
  return {
    async run(handler: Handler, map: Curriculum, input: object, answer: object) {
      next = answer;
      const response = await ask(handler, { curriculum: map, ...input });
      const data = await response.json();
      return { status: response.status, data, prompt, parts };
    },
    close() { mock.mock.restore(); },
  };
}

function verifySuccess(result: { status: number; data: { curriculum?: Curriculum; error?: string } }) {
  assert.equal(result.status, 200, result.data.error);
  assert.ok(result.data.curriculum);
  return result.data.curriculum;
}

test('a micro-topic completes in two turns with a justified answer and stays open for clarifications', async t => {
  const fixture = passingFixture(t);
  const micro = { ...curriculum, lane: 'A' as const, units: curriculum.units.slice(0, 1), blocks: curriculum.blocks.slice(0, 1) };
  try {
    const opened = verifySuccess(await fixture.run(study, micro, { action: 'start' }, lesson(micro)));
    const explained = verifySuccess(await fixture.run(study, opened, { action: 'answer', userInput: 'ejemplo' }, lesson(opened)));
    assert.equal(explained.learning?.mode, 'study');
    assert.equal(explained.units[0].status, 'en_curso');
    const assessment = 'Aplicaste la regla correctamente.';
    const finished = verifySuccess(await fixture.run(study, opened, { action: 'answer', userInput: 'Esta es mi solución' }, lesson(opened, 1, { advance: true, assessment })));
    assert.equal(finished.learning?.mode, 'complete');
    assert.equal(finished.learning?.studyTurn?.assessment, assessment);
    assert.equal(finished.units[0].status, 'validada');
    assert.equal(finished.turnCount, 2);
  } finally { fixture.close(); }
});

test('full structured course closes each lesson, isolates blind exams and runs the cuts at three and at final four', async t => {
  const fixture = passingFixture(t);
  try {
    let map = structuredClone(curriculum);
    for (let index = 0; index < 4; index++) {
      assert.equal(map.activeUnitId, us[index]);
      const start = await fixture.run(study, map, { action: 'start' }, lesson(map, 1, { zoom: { sources: [], blocks: [] } }));
      assert.match(start.prompt, /ZOOM OBLIGATORIO/);
      map = verifySuccess(start);
      assert.equal(map.learning?.studyTurn?.sourceMode, 'Verificación viva');
      assert.equal(map.units[index].zoomCompleted, true);
      assert.equal(map.learning?.projectConfirmed, index > 0);
      for (let level = 1; level <= 4; level++) {
        assert.equal(map.activePlane, level);
        const step = await fixture.run(study, map, { action: 'answer', userInput: `Respuesta razonada para el plano ${level}` }, lesson(map, Math.min(4, level + 1), { advance: true, assessment: 'La respuesta justificó el supuesto.' }));
        map = verifySuccess(step);
      }
      assert.equal(map.learning?.mode, 'exam');
      assert.deepEqual(map.learning?.history, []);
      assert.equal(map.learning?.studyTurn, undefined);
      assert.equal(canExamine(map), true);
      const noDeliverable = await ask(exam, { curriculum: map, mode: 'exam', action: 'start' });
      assert.equal(noDeliverable.status, 400);
      const premature = await ask(exam, { curriculum: map, mode: 'exam', action: 'answer', deliverableText: 'Un entregable.', userAnswer: 'Una respuesta.' });
      assert.equal(premature.status, 409);
      const open = await fixture.run(exam, map, { mode: 'exam', action: 'start', deliverableText: 'Entregable justificado con un caso' }, { content: 'Tres pruebas iniciales', verdict: 'APROBADO', questions: blindQuestions });
      assert.doesNotMatch(open.prompt, /Respuesta razonada para el plano|Distingue qué resuelve la idea/);
      map = verifySuccess(open);
      assert.equal(map.learning?.examTurn?.verdict, 'none');
      const incomplete = await fixture.run(exam, map, { mode: 'exam', action: 'answer', userAnswer: 'Respondí.' }, { content: 'Aprobado sin rúbrica', verdict: 'APROBADO' });
      assert.equal(incomplete.status, 502);
      if (index === 0) {
        const fail = await fixture.run(exam, map, { mode: 'exam', action: 'answer', userAnswer: 'Respondí.' }, {
          content: 'La prueba de transferencia requiere otra aplicación.', coveredBlockIds: [map.activeBlockId],
          rubricChecks: { ...rubric, unseenTransfer: { passed: false, evidence: 'Falta aplicar el supuesto.' } }, questions: blindQuestions,
        });
        map = verifySuccess(fail);
        assert.equal(map.learning?.examTurn?.verdict, 'BLOQUEADO');
        assert.equal(map.units[0].status, 'en_curso');
      }
      const qualified = await fixture.run(exam, map, { mode: 'exam', action: 'answer', userAnswer: 'Respuestas correctas a las pruebas' }, { content: 'Criterios completos', rubricChecks: rubric, coveredBlockIds: [map.activeBlockId] });
      map = verifySuccess(qualified);
      assert.equal(map.units[index].status, 'validada');
      if (index >= 2) {
        assert.equal(map.learning?.mode, 'cumulative');
        assert.equal(cumulativeDue(map), true);
        const begin = await fixture.run(exam, map, { mode: 'cumulative', action: 'start' }, { content: 'Dos casos transversales.', questions: cumulativeQuestions });
        map = verifySuccess(begin);
        const onlyOne = await ask(exam, { curriculum: map, mode: 'cumulative', action: 'answer', caseAnswers: ['Uno'] });
        assert.equal(onlyOne.status, 400);
        const done = await fixture.run(exam, map, { mode: 'cumulative', action: 'answer', caseAnswers: ['Caso 1 resuelto', 'Caso 2 resuelto'] }, {
          content: 'Diagnóstico basado en ambos casos.', caseChecks: [pass, pass],
          cumulativeDiagnosis: { globalEliteMastery: 'Transferencia demostrada', operationalOnly: 'Ninguna', flightHoursPending: 'Práctica avanzada' },
          benchmarks: { academic: evidence, professional },
        });
        map = verifySuccess(done);
        assert.equal(map.cumulativeAuditsCompleted, index - 1);
      }
    }
    assert.equal(map.learning?.mode, 'complete');
    assert.equal(map.cumulativeAuditsCompleted, 2);
    const portable = parseMasterMarkdown(generateMasterMarkdown(map));
    assert.ok(portable.ok);
    assert.deepEqual(JSON.parse(JSON.stringify(portable.curriculum)), JSON.parse(JSON.stringify(map)));
  } finally { fixture.close(); }
});

test('study verifies calculations, registers real attachments sent, checks plan continuity and refreshes at a completed block', async t => {
  const fixture = passingFixture(t);
  try {
    const pdfs: PrimarySource[] = [2, 3, 4, 5].map(i => ({ ...source, kind: 'PDF_CERRADO', id: `L0${i}`, title: `PDF ${i}`, unitIds: ['U1'] }));
    const nextBlock = { ...curriculum.blocks[0], id: 'B05', title: 'Siguiente bloque' };
    const startMap: Curriculum = {
      ...curriculum, sources: [...exactSources, ...pdfs],
      blocks: [...curriculum.blocks, nextBlock], units: curriculum.units.map(unit => unit.id === 'U1' ? { ...unit, blockIds: ['B01', 'B05'] } : unit),
    };
    const files = pdfs.map(({ id }) => ({ sourceId: id, fileName: `${id}.pdf`, base64Data: examplePdf().toString('base64') }));
    const start = await fixture.run(study, startMap, { action: 'start', attachedPdfs: files }, lesson(startMap, 1, {
      zoom: { sources: [], blocks: [] }, concreteExample: 'La muestra arroja 2+2=4', calculationRequired: true,
      calculations: [{ label: 'Suma del caso', operation: 'sum', values: [2, 2], expected: 4 }],
      attachmentsRead: [{ sourceId: 'L02', excerpt: exampleExcerpt }],
    }));
    let map = verifySuccess(start);
    assert.equal(start.parts.filter(part => part.type === 'input_file').length, 4);
    assert.deepEqual(map.loadedPdfIds, ['L02']);
    assert.equal(map.learning?.studyTurn?.calculations?.[0].result, 4);
    assert.equal(map.learning?.files?.filter(file => file.read).length, 1);
    const fabricated = await fixture.run(study, startMap, { action: 'start', attachedPdfs: files }, lesson(startMap, 1, {
      zoom: { sources: [], blocks: [] }, attachmentsRead: [{ sourceId: 'L02', excerpt: 'Fragmento que no aparece en ninguna página.' }],
    }));
    assert.equal(fabricated.status, 502);
    assert.match(fabricated.data.error, /no aparece/);

    const wrong = await fixture.run(study, map, { action: 'answer', userInput: 'Mi respuesta' }, lesson(map, 4, { advance: true, assessment: 'Sí' }));
    assert.equal(wrong.status, 502);
    map = {
      ...map, turnCount: 14, activePlane: 4,
      blocks: map.blocks.map(item => item.id === 'B01' ? { ...item, completedPlanes: [1, 2, 3] } : item),
      learning: { ...map.learning!, studyTurn: { ...map.learning!.studyTurn!, plane: 4 } },
    };
    const refresh = await fixture.run(study, map, { action: 'answer', userInput: 'Criterio explicado' }, lesson(map, 1, { blockId: 'B05', advance: true, assessment: 'Aplica bien el criterio.' }));
    map = verifySuccess(refresh);
    assert.equal(map.learning?.handoff, 'refresh');
    assert.equal(map.activeBlockId, 'B05');
    const portable = parseMasterMarkdown(generateHandoffPrompt(map, 'refresh'));
    assert.ok(portable.ok);
    assert.equal(portable.curriculum.activeBlockId, 'B05');
    const resumed = await fixture.run(study, portable.curriculum, { action: 'start' }, lesson(map));
    assert.doesNotMatch(resumed.prompt, /Criterio explicado/);
    const newSession = verifySuccess(resumed);
    assert.equal(newSession.turnCount, 1);
    assert.equal(newSession.learning?.handoff, undefined);
    assert.deepEqual(newSession.loadedPdfIds, []);
  } finally { fixture.close(); }
});

test('missing prerequisites, open debt and an early cumulative exam block advancement', async () => {
  assert.equal(computeDagLayout([{ ...curriculum.units[0], prerequisites: ['U99'], status: 'pendiente' }]).nodes[0].availability, 'bloqueada');
  const early = await ask(exam, { curriculum, mode: 'cumulative', action: 'start' });
  assert.equal(early.status, 409);
  const withDebt: Curriculum = { ...curriculum, blocks: curriculum.blocks.map(item => item.id === 'B01' ? { ...item, completedPlanes: [1, 2, 3, 4] } : item), debts: [{ id: 'D01', description: 'Supuesto pendiente', blockId: 'B01', targetResolution: 'Plano 4', resolved: false }] };
  assert.throws(() => openExamination(withDebt, 'exam'), /deudas/);
  const trimmed = pruneOptionalBranch(curriculum, 'U2');
  assert.deepEqual(trimmed.units.map(unit => unit.id), ['U1', 'U3']);
  assert.notEqual(trimmed.id, curriculum.id);
  assert.equal(getUnitSources('U3', trimmed.sources, trimmed.blocks).autoAi[0].id, 'L01');
});
