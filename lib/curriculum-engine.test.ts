import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditZeroOrphans,
  computeDagLayout,
  detectInputLane,
  evaluateSessionGates,
  generateHandoffPrompt,
  generateMasterMarkdown,
  parseMasterMarkdown,
} from './curriculum-engine';
import { DEMO_CURRICULUM } from './seed-data';
import { pruneOptionalBranch } from './learning-session';
import { hasSourceEvidence } from './learning-contract';

test('detectInputLane routes single discipline words to Carril C and micro questions to Carril A', () => {
  assert.equal(detectInputLane('Copywriting').lane, 'C');
  assert.equal(detectInputLane('Finanzas cuantitativas').lane, 'C');
  assert.equal(detectInputLane('¿Qué es la varianza muestral y por qué divide por n-1?').lane, 'A');
  assert.equal(detectInputLane('[AUTOPILOTO: EXAMEN CIEGO DE UNIDAD U2]').mode, 'blind_exam');
  assert.equal(detectInputLane('[AUTOPILOTO: EXAMEN ACUMULATIVO Y AUDITORÍA]').mode, 'cumulative_exam');
  assert.equal(detectInputLane('[AUTOPILOTO: CONTINUAR ESTUDIO]').mode, 'continue');
});

test('computeDagLayout assigns parallel branches to the same topological column and unlocks eligible units', () => {
  const dag = computeDagLayout(
    DEMO_CURRICULUM.units,
    DEMO_CURRICULUM.blocks,
    DEMO_CURRICULUM.sources,
    DEMO_CURRICULUM.cumulativeAuditsCompleted
  );

  assert.equal(dag.hasCycle, false);
  const byId = new Map(dag.nodes.map((n) => [n.unit.id, n]));

  // U1 has no prerequisites -> column 0, validada
  assert.equal(byId.get('U1')?.column, 0);
  assert.equal(byId.get('U1')?.availability, 'validada');

  // U2 and U3 both depend only on U1 -> parallel branch in column 1!
  assert.equal(byId.get('U2')?.column, 1);
  assert.equal(byId.get('U3')?.column, 1);
  assert.equal(byId.get('U2')?.availability, 'en_curso');
  assert.equal(byId.get('U3')?.availability, 'desbloqueada');

  // U4 depends on U2 and U3 -> column 2, bloqueada until both U2 & U3 validated
  assert.equal(byId.get('U4')?.column, 2);
  assert.equal(byId.get('U4')?.availability, 'bloqueada');

  // U6 depends on U4 and U5 -> column 3, bloqueada
  assert.equal(byId.get('U6')?.column, 3);
  assert.equal(byId.get('U6')?.availability, 'bloqueada');
});

test('computeDagLayout triggers cumulative audit due every 3 validated units', () => {
  const threeValidated = DEMO_CURRICULUM.units.map((u, idx) =>
    idx < 3 ? { ...u, status: 'validada' as const } : u
  );
  const dag = computeDagLayout(threeValidated, DEMO_CURRICULUM.blocks, DEMO_CURRICULUM.sources, 0);
  assert.equal(dag.validatedCount, 3);
  assert.equal(dag.cumulativeAuditDue, true);

  const dagAfterAudit = computeDagLayout(threeValidated, DEMO_CURRICULUM.blocks, DEMO_CURRICULUM.sources, 1);
  assert.equal(dagAfterAudit.cumulativeAuditDue, false);
});

test('auditZeroOrphans passes on seed curriculum and catches orphaned blocks', () => {
  const okAudit = auditZeroOrphans(DEMO_CURRICULUM.blocks, DEMO_CURRICULUM.sources);
  assert.equal(okAudit.ok, true);
  assert.deepEqual(okAudit.orphanBlockIds, []);

  const brokenBlocks = [
    ...DEMO_CURRICULUM.blocks,
    {
      id: 'B99',
      title: 'Bloque Huérfano',
      competencies: 'Sin fuente primaria',
      sourceIds: ['L999'],
      axis: 'Frontera' as const,
      unitId: 'U1',
      completedPlanes: [],
    },
  ];
  const failAudit = auditZeroOrphans(brokenBlocks, DEMO_CURRICULUM.sources);
  assert.equal(failAudit.ok, false);
  assert.deepEqual(failAudit.orphanBlockIds, ['B99']);
});

test('generateMasterMarkdown and parseMasterMarkdown round-trip cleanly', () => {
  const md = generateMasterMarkdown(DEMO_CURRICULUM);
  assert.match(md, /# Archivo Maestro: Ingeniería de Experimentación y Causalidad Digital/);
  assert.match(md, /## Biblioteca Primaria Canónica/);
  assert.match(md, /## Grafo de Unidades/);

  const parsed = parseMasterMarkdown(md, 'test-user');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.curriculum.units.length, DEMO_CURRICULUM.units.length);
    assert.equal(parsed.curriculum.sources.length, DEMO_CURRICULUM.sources.length);
    assert.equal(parsed.curriculum.blocks.length, DEMO_CURRICULUM.blocks.length);
  }

  const invalid = parseMasterMarkdown('   ');
  assert.equal(invalid.ok, false);
});

test('generateHandoffPrompt scopes closed PDFs strictly to target unit and evaluates session gates', () => {
  const prompt = generateHandoffPrompt(DEMO_CURRICULUM, 'blind_exam', 'U2');
  assert.match(prompt, /\[AUTOPILOTO: EXAMEN CIEGO DE UNIDAD U2\]/);
  assert.match(prompt, /\[L01\]/);
  assert.match(prompt, /NO subir/);

  const gatesTurn15 = evaluateSessionGates({ ...DEMO_CURRICULUM, turnCount: 15 });
  assert.equal(gatesTurn15.compuertaAContextRefresh, true);
  assert.equal(gatesTurn15.compuertaBReadyForExam, false);

  // Mark all U2 blocks completed and clear debts -> Compuerta B triggers
  const u2Unit = DEMO_CURRICULUM.units.find((u) => u.id === 'U2')!;
  const allDoneBlocks = DEMO_CURRICULUM.blocks.map((b) =>
    u2Unit.blockIds.includes(b.id) ? { ...b, completedPlanes: [1, 2, 3, 4] as (1 | 2 | 3 | 4)[] } : b
  );
  const gatesExamReady = evaluateSessionGates({
    ...DEMO_CURRICULUM,
    blocks: allDoneBlocks,
    debts: [],
  });
  assert.equal(gatesExamReady.compuertaBReadyForExam, true);
});

test('computeUnitProgress, computeThreeAxisCoverage, computeContextHealth and APA export calculate real values', async () => {
  const mod = await import('./curriculum-engine');
  const u1 = DEMO_CURRICULUM.units.find((u) => u.id === 'U1')!;
  const u2 = DEMO_CURRICULUM.units.find((u) => u.id === 'U2')!;

  assert.equal(mod.computeUnitProgress(u1, DEMO_CURRICULUM.blocks).percent, 100);
  const u2Prog = mod.computeUnitProgress(u2, DEMO_CURRICULUM.blocks);
  assert.ok(u2Prog.percent > 0 && u2Prog.percent < 100);

  const axes = mod.computeThreeAxisCoverage(DEMO_CURRICULUM.blocks);
  assert.equal(axes.length, 3);
  assert.equal(axes[0].axis, 'Académico');
  assert.ok(axes.every((a) => a.percent >= 0 && a.percent <= 100));

  const healthOk = mod.computeContextHealth(4, 15);
  assert.equal(healthOk.needsRefresh, false);
  assert.equal(healthOk.statusLabel, 'Óptima');

  const healthGate = mod.computeContextHealth(15, 15);
  assert.equal(healthGate.needsRefresh, true);
  assert.equal(healthGate.statusLabel, 'Listo para salto');

  const apa = mod.formatApaBibliography(DEMO_CURRICULUM);
  assert.match(apa, /\[L01\]/);
  assert.match(apa, /Bibliografía Primaria 1:1/);
});


test('beginner phrasing does not shorten a whole discipline and editable exports reopen', () => {
  assert.equal(detectInputLane('Póker Texas Hold’em').lane, 'C');
  assert.equal(detectInputLane('Quiero aprender Póker Texas Hold’em desde cero').lane, 'C');
  const edited = generateMasterMarkdown(DEMO_CURRICULUM).replace(/^# Archivo Maestro: .+$/m, '# Archivo Maestro: Mi mapa revisado');
  const parsed = parseMasterMarkdown(edited);
  assert.ok(parsed.ok && parsed.curriculum.title === 'Mi mapa revisado');
});

test('removing the active branch gives an importable copy', () => {
  const reduced = pruneOptionalBranch(DEMO_CURRICULUM, DEMO_CURRICULUM.activeUnitId);
  const result = parseMasterMarkdown(JSON.stringify({ format: 'skill-atlas', version: 1, map: reduced }));
  assert.ok(result.ok);
  assert.equal(result.curriculum.activeUnitId, 'U1');
  assert.equal(result.curriculum.activeBlockId, 'B01');
});

test('a matching citation title does not validate another destination', () => {
  const title = 'Reglas oficiales del torneo';
  const evidenceUrl = 'https://cita.example/articulo';
  const source = { ...DEMO_CURRICULUM.sources[0], title, url: 'https://obra.example/obra-sin-verificar', evidenceUrl };
  assert.equal(hasSourceEvidence(source, [{ uri: evidenceUrl, title }]), false);
});
