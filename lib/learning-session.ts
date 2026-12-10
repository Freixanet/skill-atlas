import { generateHandoffPrompt, getUnitSources, requiredCumulativeAudits } from './curriculum-engine';
import { LearningError } from './learning-contract';
import type { Curriculum, CurriculumUnit, ExamTurnStructured, LearningSession, PlaneNumber, StudyTurnStructured } from './types';

export const planeNumbers = [1, 2, 3, 4] as const;
export const normalizedCommand = (input: string) => input.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function activeUnit(curriculum: Curriculum) {
  const unit = curriculum.units.find(item => item.id === curriculum.activeUnitId);
  if (!unit) throw new LearningError('El Archivo Maestro no tiene un paso activo.');
  return unit;
}

export function isAvailable(curriculum: Curriculum, unit: CurriculumUnit) {
  return unit.prerequisites.every(id => curriculum.units.find(item => item.id === id)?.status === 'validada');
}

export function cumulativeDue(curriculum: Curriculum) {
  if (curriculum.lane === 'A') return false;
  const validated = curriculum.units.filter(unit => unit.status === 'validada').length;
  return curriculum.cumulativeAuditsCompleted < requiredCumulativeAudits(validated, curriculum.units.length);
}

export function unresolvedUnitDebts(curriculum: Curriculum, unit = activeUnit(curriculum)) {
  return curriculum.debts.filter(debt => !debt.resolved && unit.blockIds.includes(debt.blockId));
}

export function nextPosition(curriculum: Curriculum, unit = activeUnit(curriculum)) {
  for (const id of unit.blockIds) {
    const block = curriculum.blocks.find(item => item.id === id);
    if (!block) throw new LearningError(`Falta el bloque ${id}.`);
    const plane = planeNumbers.find(candidate => !block.completedPlanes.includes(candidate));
    if (plane) return { blockId: id, plane };
  }
  return null;
}

export function canExamine(curriculum: Curriculum, unit = activeUnit(curriculum)) {
  return curriculum.lane !== 'A' && unit.status !== 'validada' && isAvailable(curriculum, unit) && !nextPosition(curriculum, unit) && !unresolvedUnitDebts(curriculum, unit).length;
}

export function studySession(curriculum: Curriculum, requestedUnitId?: string): Curriculum {
  const current = curriculum.learning;
  if (current?.mode === 'exam' || current?.mode === 'cumulative' || cumulativeDue(curriculum)) {
    throw new LearningError('Termina el examen pendiente para continuar estudiando.', 409);
  }
  if (current?.mode === 'complete') throw new LearningError('Este recorrido ya está cerrado.', 409);
  const unit = curriculum.units.find(item => item.id === (requestedUnitId ?? curriculum.activeUnitId));
  if (!unit || !isAvailable(curriculum, unit) || unit.status === 'validada') {
    throw new LearningError('Elige un paso pendiente cuyos prerrequisitos estén validados.', 409);
  }
  const switching = unit.id !== curriculum.activeUnitId;
  if (switching && current?.history.length && !current.handoff) {
    throw new LearningError('Retoma el paso activo para conservar su sesión y su progreso.', 409);
  }
  const reset = switching || current?.handoff === 'refresh' || current?.handoff === 'continue';
  const position = nextPosition(curriculum, unit) ?? { blockId: unit.blockIds.at(-1)!, plane: 4 as const };
  return {
    ...curriculum,
    activeUnitId: unit.id, activeBlockId: position.blockId, activePlane: position.plane,
    turnCount: reset || !current ? 0 : curriculum.turnCount,
    loadedPdfIds: reset ? [] : curriculum.loadedPdfIds,
    units: curriculum.units.map(item => item.id === unit.id && item.status === 'pendiente' ? { ...item, status: 'en_curso' } : item),
    learning: reset || !current ? { mode: 'study', history: [], projectConfirmed: current?.projectConfirmed } : current,
  };
}

export function recordProgress(curriculum: Curriculum): Curriculum {
  return {
    ...curriculum,
    blocks: curriculum.blocks.map(block => block.id === curriculum.activeBlockId ? {
      ...block, completedPlanes: curriculum.lane === 'A' ? [...planeNumbers] : [...new Set([...block.completedPlanes, curriculum.activePlane])],
    } : block),
  };
}

export function openExamination(curriculum: Curriculum, mode: 'exam' | 'cumulative'): Curriculum {
  if (mode === 'cumulative' ? !cumulativeDue(curriculum) : !canExamine(curriculum) || cumulativeDue(curriculum)) {
    throw new LearningError(mode === 'exam' ? 'Completa los cuatro planos y salda las deudas del paso antes del examen.' : 'El corte acumulativo se abre al alcanzar su hito de validación.', 409);
  }
  if (curriculum.learning?.mode === mode) return curriculum;
  return {
    ...curriculum, turnCount: 0, loadedPdfIds: [],
    learning: { mode, history: [], handoff: mode === 'exam' ? 'blind_exam' : 'cumulative_audit', projectConfirmed: curriculum.learning?.projectConfirmed },
    updatedAtIso: new Date().toISOString(),
  };
}

function nextStudyAfterExam(curriculum: Curriculum): Curriculum {
  const next = curriculum.units.find(unit => unit.status !== 'validada' && isAvailable(curriculum, unit));
  if (!next) return { ...curriculum, learning: { mode: 'complete', history: [], examTurn: curriculum.learning?.examTurn, projectConfirmed: curriculum.learning?.projectConfirmed } };
  const position = nextPosition(curriculum, next) ?? { blockId: next.blockIds.at(-1)!, plane: 4 as const };
  return {
    ...curriculum, activeUnitId: next.id, activeBlockId: position.blockId, activePlane: position.plane, turnCount: 0, loadedPdfIds: [],
    learning: { mode: 'study', history: [], examTurn: curriculum.learning?.examTurn, handoff: 'continue', projectConfirmed: curriculum.learning?.projectConfirmed },
  };
}

export function finishExam(curriculum: Curriculum, turn: ExamTurnStructured): Curriculum {
  if (turn.verdict !== 'APROBADO') return curriculum;
  if (turn.mode === 'exam') {
    if (!canExamine(curriculum) || turn.unitId !== curriculum.activeUnitId) throw new LearningError('El paso del examen ya no está disponible.', 409);
    const updated: Curriculum = {
      ...curriculum, units: curriculum.units.map(unit => unit.id === turn.unitId ? { ...unit, status: 'validada' } : unit),
    };
    if (cumulativeDue(updated)) {
      const pending = openExamination(updated, 'cumulative');
      return { ...pending, learning: { ...pending.learning!, examTurn: turn } };
    }
    return nextStudyAfterExam(updated);
  }
  if (!cumulativeDue(curriculum)) throw new LearningError('Ya se registró este corte acumulativo.', 409);
  const updated = { ...curriculum, cumulativeAuditsCompleted: curriculum.cumulativeAuditsCompleted + 1 };
  if (cumulativeDue(updated)) {
    return { ...updated, learning: { mode: 'cumulative', history: [], examTurn: turn, handoff: 'cumulative_audit', projectConfirmed: updated.learning?.projectConfirmed } };
  }
  return nextStudyAfterExam(updated);
}

export function handoffText(curriculum: Curriculum) {
  const handoff = curriculum.learning?.handoff;
  return handoff ? generateHandoffPrompt(curriculum, handoff) : undefined;
}

export function studyTurnText(turn: StudyTurnStructured) {
  return [turn.assessment, turn.hook, turn.concreteExample, ...turn.coreParagraphs, turn.formalization, turn.microChallenge].filter(Boolean).join('\n\n');
}

export function appendHistory(session: LearningSession, message: string, answer: string) {
  return [...session.history, { role: 'user' as const, text: message }, { role: 'assistant' as const, text: answer }].slice(-30);
}

export function filesForSession(curriculum: Curriculum, mode: LearningSession['mode']) {
  if (mode !== 'cumulative') return getUnitSources(curriculum.activeUnitId, curriculum.sources, curriculum.blocks).closedPdfs;
  return [...new Map(curriculum.units.filter(unit => unit.status === 'validada')
    .flatMap(unit => getUnitSources(unit.id, curriculum.sources, curriculum.blocks).closedPdfs)
    .map(source => [source.id, source])).values()];
}

export function positionAfter(curriculum: Curriculum, advance: boolean): { blockId: string; plane: PlaneNumber } {
  const current = { blockId: curriculum.activeBlockId, plane: curriculum.activePlane };
  return advance ? nextPosition(recordProgress(curriculum)) ?? current : current;
}

export function pruneOptionalBranch(curriculum: Curriculum, unitId: string): Curriculum {
  if (curriculum.learning || unitId === curriculum.units[0]?.id || !curriculum.units.some(unit => unit.id === unitId)) {
    throw new LearningError('Elige una rama opcional antes de empezar a estudiar.');
  }
  const removed = new Set([unitId]);
  let grew: boolean;
  do {
    const previousSize = removed.size;
    for (const unit of curriculum.units) {
      if (unit.prerequisites.some(id => removed.has(id))) removed.add(unit.id);
    }
    grew = previousSize !== removed.size;
  } while (grew);
  const units = curriculum.units.filter(unit => !removed.has(unit.id));
  const blocks = curriculum.blocks.filter(block => !removed.has(block.unitId));
  const referenced = new Set(blocks.flatMap(block => block.sourceIds));
  const keptBlocks = new Set(blocks.map(block => block.id));
  const activeUnit = units.find(unit => unit.id === curriculum.activeUnitId) ?? units[0];
  const activeBlock = activeUnit.blockIds.includes(curriculum.activeBlockId)
    ? curriculum.activeBlockId : activeUnit.blockIds[0];
  const moved = activeBlock !== curriculum.activeBlockId;
  const now = new Date().toISOString();
  return {
    ...curriculum, id: `curr_${crypto.randomUUID()}`, title: `${curriculum.title} · ruta reducida`, units, blocks,
    activeUnitId: activeUnit.id, activeBlockId: activeBlock,
    activePlane: moved ? 1 : curriculum.activePlane, turnCount: moved ? 0 : curriculum.turnCount,
    debts: curriculum.debts.filter(debt => keptBlocks.has(debt.blockId)),
    loadedPdfIds: moved ? [] : curriculum.loadedPdfIds.filter(id => referenced.has(id)),
    sources: curriculum.sources.filter(source => referenced.has(source.id)).map(source => ({ ...source, unitIds: source.unitIds.filter(id => !removed.has(id)) })),
    research: curriculum.research ? {
      ...curriculum.research,
      dimensions: curriculum.research.dimensions.map(dimension => {
        const blockIds = dimension.blockIds.filter(id => keptBlocks.has(id));
        return { ...dimension, blockIds, reason: blockIds.length ? dimension.reason : dimension.reason ?? 'Rama aplazada por el estudiante.' };
      }),
    } : undefined,
    createdAtIso: now, updatedAtIso: now, isDemo: false,
  };
}
