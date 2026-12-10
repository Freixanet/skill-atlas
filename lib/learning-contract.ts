import { z } from 'zod';
import type { Curriculum, GroundingCitation, PrimarySource } from './types';

export class LearningError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const nonempty = z.string().trim().min(1);
const plane = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const tag = z.enum(['Consenso empírico', 'Heurística de oficio', 'Simplificación temporal', 'Debate / Replicación cuestionada']);
const unitId = z.string().regex(/^U\d+$/);
const blockId = z.string().regex(/^B\d+$/);
const sourceId = z.string().regex(/^L\d+$/);
const axis = z.enum(['Académico', 'Élite Profesional', 'Frontera']);
export const citationSchema = z.object({ uri: nonempty, title: nonempty, canonicalUri: nonempty.optional() });
export const primarySourceSchema = z.object({
  id: sourceId,
  kind: z.enum(['AUTO_IA', 'PDF_CERRADO']),
  authorYear: nonempty,
  title: nonempty,
  scopeNote: nonempty,
  replicationWarning: nonempty.optional(),
  unitIds: z.array(unitId),
  url: nonempty.optional(),
  isbn: nonempty.optional(),
  coverUrl: nonempty.optional(),
  evidenceUrl: nonempty.optional(),
});
export const atomicBlockSchema = z.object({
  id: blockId,
  title: nonempty,
  competencies: nonempty,
  sourceIds: z.array(sourceId).min(1),
  axis,
  unitId,
  completedPlanes: z.array(plane),
  isZoomInjected: z.boolean().optional(),
  sourceAnchors: z.array(z.object({ sourceId, section: nonempty })).optional(),
});
export const unitSchema = z.object({
  id: unitId,
  title: nonempty,
  summary: nonempty,
  shortSummary: nonempty.optional(),
  blockIds: z.array(blockId).min(1),
  prerequisites: z.array(unitId),
  deliverable: nonempty,
  status: z.enum(['pendiente', 'en_curso', 'validada']),
  zoomCompleted: z.boolean().optional(),
});
export const conceptDebtSchema = z.object({
  id: nonempty, description: nonempty, blockId, targetResolution: nonempty, resolved: z.boolean(),
});
export const findingSchema = z.object({ area: nonempty, finding: nonempty, evidenceUrl: nonempty });
export const dimensionSchema = z.object({ dimension: z.number().int().min(1).max(7), blockIds: z.array(blockId), reason: nonempty.optional() });
const calculationSchema = z.object({ expression: nonempty, result: z.number(), engine: z.enum(['Python', 'Python WASM', 'JavaScript']) });
const studyTurnSchema = z.object({
  id: nonempty, role: z.enum(['assistant', 'user']), unitId, blockId,
  blockIndexInUnit: z.number().int().positive(), totalBlocksInUnit: z.number().int().positive(),
  plane, planeLabel: nonempty, sourceAnchor: nonempty,
  sourceMode: z.enum(['PDF literal adjunto', 'EPUB literal adjunto', 'Verificación viva', 'Síntesis sin PDF']),
  epistemicTag: tag, assessment: nonempty.optional(), hook: nonempty, coreParagraphs: z.array(nonempty),
  concreteExample: nonempty.optional(), formalization: nonempty.optional(), antiErrorVaccine: nonempty.optional(),
  debtControl: nonempty.optional(), sideNote: nonempty.optional(), microChallenge: nonempty.optional(),
  options: z.array(nonempty).optional(), zoomNotice: nonempty.optional(), citations: z.array(citationSchema).optional(),
  calculations: z.array(calculationSchema).optional(), attachmentEvidence: z.object({ sourceId, location: nonempty, excerpt: nonempty.optional() }).optional(),
  userText: nonempty.optional(), createdAtIso: nonempty,
});
export const rubricKeys = ['deliverableAudit', 'feynmanPrecision', 'unseenTransfer', 'subtleFlawDetection'] as const;
export const diagnosisKeys = ['globalEliteMastery', 'operationalOnly', 'flightHoursPending'] as const;
const examTurnSchema = z.object({
  id: nonempty, role: z.enum(['assistant', 'user']), mode: z.enum(['exam', 'cumulative']), unitId,
  content: nonempty, verdict: z.enum(['none', 'APROBADO', 'BLOQUEADO']),
  rubricChecks: z.record(z.enum(rubricKeys), nonempty).optional(),
  cumulativeDiagnosis: z.record(z.enum(diagnosisKeys), nonempty).optional(),
  citations: z.array(citationSchema).optional(), createdAtIso: nonempty,
});
const sessionSchema = z.object({
  mode: z.enum(['study', 'exam', 'cumulative', 'complete']),
  handoff: z.enum(['refresh', 'blind_exam', 'continue', 'cumulative_audit']).optional(),
  history: z.array(z.object({ role: z.enum(['assistant', 'user']), text: nonempty })),
  studyTurn: studyTurnSchema.optional(), examTurn: examTurnSchema.optional(), deliverable: nonempty.optional(),
  projectConfirmed: z.boolean().optional(),
  examRound: z.number().int().nonnegative().optional(),
  files: z.array(z.object({ sourceId, fileName: nonempty, read: z.boolean() })).optional(),
});
export const curriculumSchema = z.object({
  id: nonempty, ownerId: nonempty, title: nonempty, lane: z.enum(['A', 'B', 'C']),
  level: nonempty.optional(), estimatedDuration: nonempty.optional(),
  academicAxis: z.string(), eliteAxis: z.string(), frontierAxis: z.string(), projectContext: z.string(), epistemicBoundaryNote: z.string(),
  activeUnitId: unitId, activeBlockId: blockId, activePlane: plane,
  turnCount: z.number().int().nonnegative(), cumulativeAuditsCompleted: z.number().int().nonnegative(),
  sources: z.array(primarySourceSchema), blocks: z.array(atomicBlockSchema), units: z.array(unitSchema),
  debts: z.array(conceptDebtSchema), loadedPdfIds: z.array(sourceId),
  verificationCitations: z.array(citationSchema).optional(),
  research: z.object({
    waves: z.array(z.object({ findings: z.array(findingSchema), citations: z.array(citationSchema) })),
    dimensions: z.array(dimensionSchema),
  }).optional(),
  learning: sessionSchema.optional(),
  createdAtIso: nonempty, updatedAtIso: nonempty, isDemo: z.boolean().optional(),
}) satisfies z.ZodType<Curriculum>;

export function validateGraph({ units, blocks, sources }: Pick<Curriculum, 'units' | 'blocks' | 'sources'>) {
  const unitById = new Map(units.map(unit => [unit.id, unit]));
  const blockById = new Map(blocks.map(block => [block.id, block]));
  const sourceIds = new Set(sources.map(source => source.id));
  if (!units.length || !blocks.length || unitById.size !== units.length || blockById.size !== blocks.length || sourceIds.size !== sources.length) {
    throw new LearningError('El Archivo Maestro necesita unidades y bloques con identificadores únicos.');
  }
  for (const unit of units) {
    if (!unit.blockIds.length || new Set(unit.blockIds).size !== unit.blockIds.length || unit.blockIds.some(id => blockById.get(id)?.unitId !== unit.id)) {
      throw new LearningError(`Los bloques de ${unit.id} no coinciden con la unidad.`);
    }
    if (new Set(unit.prerequisites).size !== unit.prerequisites.length || unit.prerequisites.some(id => !unitById.has(id))) {
      throw new LearningError(`Revisa los prerrequisitos de ${unit.id}.`);
    }
  }
  for (const block of blocks) {
    if (!unitById.get(block.unitId)?.blockIds.includes(block.id)) throw new LearningError(`${block.id} está fuera de su unidad.`);
    if (!block.sourceIds.length || block.sourceIds.some(id => !sourceIds.has(id))) throw new LearningError(`${block.id} carece de una referencia primaria válida.`);
    if (block.sourceAnchors?.some(({ sourceId: id }) => !block.sourceIds.includes(id))) {
      throw new LearningError(`${block.id} apunta a una sección de una fuente ajena al bloque.`);
    }
  }
  for (const source of sources) {
    if (source.unitIds.some(id => !unitById.has(id))) throw new LearningError(`${source.id} apunta a una unidad que no existe.`);
  }
  const path = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string) {
    if (path.has(id)) throw new LearningError('El mapa contiene un ciclo de prerrequisitos.');
    if (visited.has(id)) return;
    path.add(id);
    for (const prerequisite of unitById.get(id)!.prerequisites) visit(prerequisite);
    path.delete(id);
    visited.add(id);
  }
  for (const id of unitById.keys()) visit(id);
}

export function readCurriculum(input: unknown): Curriculum {
  const result = curriculumSchema.safeParse(input);
  if (!result.success) throw new LearningError('Faltan datos válidos en el Archivo Maestro.');
  const map = result.data;
  validateGraph(map);
  if (!map.units.find(unit => unit.id === map.activeUnitId)?.blockIds.includes(map.activeBlockId)) {
    throw new LearningError('El bloque activo no pertenece a la unidad activa.');
  }
  return map;
}

export function evidenceKey(input: string): string {
  try {
    const url = new URL(input);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    url.hash = '';
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href.replace(/\/$/, '');
  } catch {
    return '';
  }
}

export function hasEvidence(input: string, citations: GroundingCitation[]) {
  const key = evidenceKey(input);
  return Boolean(key && citations.some(({ uri, canonicalUri }) => evidenceKey(uri) === key || (canonicalUri && evidenceKey(canonicalUri) === key)));
}

export function isSpecificSource(input: string) {
  const key = evidenceKey(input);
  if (!key) return false;
  const url = new URL(key);
  return url.pathname !== '/' || url.searchParams.size > 0;
}

export function hasSourceEvidence(source: PrimarySource, citations: GroundingCitation[]) {
  if (!source.url || !isSpecificSource(source.url) || !source.evidenceUrl) return false;
  const match = citations.find(citation => hasEvidence(source.evidenceUrl!, [citation]));
  if (!match) return false;
  if (hasEvidence(source.url, [match])) return true;
  // A bibliographic database or a search redirect can use a different URL for the same work.
  const words = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^\w\u00c0-\uffff]+/).filter(word => word.length >= 3);
  const titleWords = [...new Set(words(source.title))];
  const evidenceWords = new Set(words(match.title));
  return titleWords.length > 0 && titleWords.filter(word => evidenceWords.has(word)).length >= Math.ceil(titleWords.length * 0.75);
}
