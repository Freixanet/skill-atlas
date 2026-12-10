import { readCurriculum, validateGraph } from './learning-contract';
import type {
  AtomicBlock,
  Curriculum,
  CurriculumUnit,
  DagAvailability,
  DagEdge,
  DagGraphResult,
  DagNodeLayout,
  LaneType,
  PlaneNumber,
  PrimarySource,
} from './types';

export const PLANE_LABELS: Record<PlaneNumber, string> = {
  1: 'Intuición',
  2: 'Formalización',
  3: 'Aplicación y casos límite',
  4: 'Criterio técnico',
};

export interface InputDetectionResult {
  mode: 'new' | 'continue' | 'blind_exam' | 'cumulative_exam';
  lane: LaneType;
  cleanedTopic: string;
}

/**
 * Step 1 automatic routing from the skill specification:
 * - Autopilot headers route directly to continue / blind_exam / cumulative_exam
 * - Short general discipline nouns (1-3 words) default to Carril C (full discipline)
 * - Specific narrow questions default to Carril A or B
 */
export function detectInputLane(rawInput: string, explicitLane?: LaneType): InputDetectionResult {
  const trimmed = rawInput.trim();
  const upper = trimmed.toUpperCase();

  if (upper.includes('[AUTOPILOTO: EXAMEN ACUMULATIVO')) {
    return { mode: 'cumulative_exam', lane: 'C', cleanedTopic: trimmed };
  }
  if (upper.includes('[AUTOPILOTO: EXAMEN CIEGO')) {
    return { mode: 'blind_exam', lane: 'C', cleanedTopic: trimmed };
  }
  if (upper.includes('[AUTOPILOTO: CONTINUAR ESTUDIO')) {
    return { mode: 'continue', lane: 'C', cleanedTopic: trimmed };
  }

  if (explicitLane) {
    return { mode: 'new', lane: explicitLane, cleanedTopic: trimmed };
  }

  const scopeText = trimmed.replace(/^(?:quiero aprender|quiero estudiar|aprende|aprender)\s+/i, '')
    .replace(/\s+(?:desde cero|para principiantes)[.!?]*$/i, '').trim();
  const words = scopeText.split(/\s+/).filter(Boolean);
  const lower = trimmed.toLowerCase();

  const microMarkers = ['qué es', 'que es', 'diferencia entre', 'cómo funciona', 'como funciona', 'fórmula de', 'formula de'];
  if (microMarkers.some((m) => lower.startsWith(m)) || (words.length >= 6 && trimmed.includes('?'))) {
    return { mode: 'new', lane: 'A', cleanedTopic: trimmed };
  }

  if (words.length >= 4 && words.length <= 7) {
    return { mode: 'new', lane: 'B', cleanedTopic: trimmed };
  }

  // 1-3 words default to Carril C (full discipline / profession)
  return { mode: 'new', lane: 'C', cleanedTopic: trimmed };
}

/**
 * Computes a true topological DAG layout (parallel branches allowed, never forced linear).
 * Also computes unit availability and 3-unit cumulative audit milestones.
 */
export function computeDagLayout(
  units: CurriculumUnit[],
  blocks: AtomicBlock[] = [],
  sources: PrimarySource[] = [],
  cumulativeAuditsCompleted = 0
): DagGraphResult {
  const unitMap = new Map<string, CurriculumUnit>();
  for (const u of units) {
    unitMap.set(u.id, u);
  }

  // Build adjacency & in-degree
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const u of units) {
    inDegree.set(u.id, 0);
    dependents.set(u.id, []);
  }

  const edges: DagEdge[] = [];
  for (const u of units) {
    for (const prereqId of u.prerequisites) {
      if (!unitMap.has(prereqId) || prereqId === u.id) continue;
      inDegree.set(u.id, (inDegree.get(u.id) ?? 0) + 1);
      dependents.get(prereqId)?.push(u.id);
      const prereqUnit = unitMap.get(prereqId)!;
      edges.push({
        from: prereqId,
        to: u.id,
        satisfied: prereqUnit.status === 'validada',
      });
    }
  }

  // Kahn topological sort + longest-path column depth
  const queue: string[] = [];
  const depth = new Map<string, number>();

  for (const u of units) {
    if ((inDegree.get(u.id) ?? 0) === 0) {
      queue.push(u.id);
      depth.set(u.id, 0);
    }
  }

  const visited: string[] = [];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    visited.push(currentId);
    const currentDepth = depth.get(currentId) ?? 0;

    for (const nextId of dependents.get(currentId) ?? []) {
      const candidateDepth = currentDepth + 1;
      if (candidateDepth > (depth.get(nextId) ?? 0)) {
        depth.set(nextId, candidateDepth);
      }
      const nextIn = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextIn);
      if (nextIn === 0) {
        queue.push(nextId);
      }
    }
  }

  const hasCycle = visited.length < units.length;
  if (hasCycle) {
    for (const u of units) {
      if (!depth.has(u.id)) {
        depth.set(u.id, Math.max(0, visited.length));
      }
    }
  }

  // Group by column preserving original unit order
  const colGroups = new Map<number, CurriculumUnit[]>();
  let maxCol = 0;
  for (const u of units) {
    const col = depth.get(u.id) ?? 0;
    if (col > maxCol) maxCol = col;
    const arr = colGroups.get(col) ?? [];
    arr.push(u);
    colGroups.set(col, arr);
  }

  const blockMap = new Map(blocks.map((b) => [b.id, b]));
  const nodes: DagNodeLayout[] = [];
  let maxRows = 1;

  for (let c = 0; c <= maxCol; c++) {
    const group = colGroups.get(c) ?? [];
    if (group.length > maxRows) maxRows = group.length;

    group.forEach((unit, rowIdx) => {
      const prereqsSatisfied = unit.prerequisites.every((pid) => {
        const p = unitMap.get(pid);
        return p?.status === 'validada';
      });

      let availability: DagAvailability;
      if (unit.status === 'validada') {
        availability = 'validada';
      } else if (!prereqsSatisfied) {
        availability = 'bloqueada';
      } else if (unit.status === 'en_curso') {
        availability = 'en_curso';
      } else {
        availability = 'desbloqueada';
      }

      const unitSources = getUnitSources(unit.id, sources, blocks);
      const unitBlocks = unit.blockIds.map((id) => blockMap.get(id)).filter(Boolean) as AtomicBlock[];
      const completedBlockCount = unitBlocks.filter((b) => b.completedPlanes.length >= 4).length;

      nodes.push({
        unit,
        column: c,
        row: rowIdx,
        availability,
        closedPdfCount: unitSources.closedPdfs.length,
        autoAiCount: unitSources.autoAi.length,
        completedBlockCount,
        totalBlockCount: unit.blockIds.length,
      });
    });
  }

  const validatedCount = units.filter((u) => u.status === 'validada').length;
  const cumulativeAuditDue = requiredCumulativeAudits(validatedCount, units.length) > cumulativeAuditsCompleted;
  const nextCumulativeGateAt = Math.min(units.length, (cumulativeAuditsCompleted + 1) * 3);

  return {
    nodes,
    edges,
    maxColumns: maxCol + 1,
    maxRows,
    hasCycle,
    validatedCount,
    nextCumulativeGateAt,
    cumulativeAuditDue,
  };
}

export function requiredCumulativeAudits(validated: number, total: number) {
  return validated === total ? Math.ceil(total / 3) : Math.floor(validated / 3);
}

/**
 * Returns closed PDFs vs Auto-IA sources scoped strictly to a specific unit.
 */
export function getUnitSources(
  unitId: string,
  sources: PrimarySource[],
  blocks: AtomicBlock[]
): { closedPdfs: PrimarySource[]; autoAi: PrimarySource[] } {
  const unitBlockSourceIds = new Set<string>();
  for (const b of blocks) {
    if (b.unitId === unitId) {
      for (const sid of b.sourceIds) {
        unitBlockSourceIds.add(sid);
      }
    }
  }

  const matched = sources.filter(
    (s) => s.unitIds.includes(unitId) || unitBlockSourceIds.has(s.id)
  );

  return {
    closedPdfs: matched.filter((s) => s.kind === 'PDF_CERRADO'),
    autoAi: matched.filter((s) => s.kind === 'AUTO_IA'),
  };
}

/**
 * Audits zero-orphan invariant: every atomic block must point to at least one existing primary source [L##].
 */
export function auditZeroOrphans(
  blocks: AtomicBlock[],
  sources: PrimarySource[]
): { ok: boolean; orphanBlockIds: string[] } {
  const sourceIds = new Set(sources.map((s) => s.id));
  const orphanBlockIds: string[] = [];

  for (const b of blocks) {
    const validRefs = b.sourceIds.filter((sid) => sourceIds.has(sid));
    if (validRefs.length === 0) {
      orphanBlockIds.push(b.id);
    }
  }

  return {
    ok: orphanBlockIds.length === 0,
    orphanBlockIds,
  };
}

export interface SessionGatesState {
  compuertaAContextRefresh: boolean;
  compuertaBReadyForExam: boolean;
  unresolvedDebtsCount: number;
  allActiveUnitBlocksDone: boolean;
}

/**
 * Evaluates Compuerta A (~15 turns refresh warning) and Compuerta B (Unit complete + 0 unresolved debts -> Virgin Exam).
 */
export function evaluateSessionGates(curriculum: Curriculum): SessionGatesState {
  const activeUnit = curriculum.units.find((u) => u.id === curriculum.activeUnitId);
  const unresolvedDebtsCount = curriculum.debts.filter((d) => !d.resolved).length;

  let allActiveUnitBlocksDone = false;
  if (activeUnit && activeUnit.blockIds.length > 0) {
    const blockMap = new Map(curriculum.blocks.map((b) => [b.id, b]));
    allActiveUnitBlocksDone = activeUnit.blockIds.every((bid) => {
      const b = blockMap.get(bid);
      return b ? b.completedPlanes.length >= 4 : false;
    });
  }

  return {
    compuertaAContextRefresh: curriculum.turnCount >= 15,
    compuertaBReadyForExam:
      Boolean(activeUnit && activeUnit.status !== 'validada' && allActiveUnitBlocksDone && unresolvedDebtsCount === 0),
    unresolvedDebtsCount,
    allActiveUnitBlocksDone,
  };
}

/**
 * Generates the exact shielded Markdown Master File (Archivo Maestro) from the skill specification.
 */
export function generateMasterMarkdown(curriculum: Curriculum, includeSnapshot = true): string {
  const validatedUnits = curriculum.units.filter((u) => u.status === 'validada').length;
  const completedBlocks = curriculum.blocks.filter((b) => b.completedPlanes.length >= 4).length;
  const totalAudits = curriculum.lane === 'A' ? 0 : Math.ceil(curriculum.units.length / 3);

  const lines: string[] = [
    `# Archivo Maestro: ${curriculum.title}`,
    '',
    `- **Canon Eje Académico Global**: ${curriculum.academicAxis}`,
    `- **Canon Eje Élite Profesional**: ${curriculum.eliteAxis}`,
    `- **Canon Eje Frontera y Contra-Canon Empírico**: ${curriculum.frontierAxis}`,
    `- **Proyecto / Caso Real Transversal**: ${curriculum.projectContext || 'Pendiente de fijar al abrir U1'}`,
    `- **Progreso**: ${validatedUnits}/${curriculum.units.length} unidades validadas | ${completedBlocks}/${curriculum.blocks.length} bloques cubiertos | ${curriculum.cumulativeAuditsCompleted}/${totalAudits} cortes acumulativos`,
    '',
    '## Biblioteca Primaria Canónica (Cobertura 1:1 y Triaje Automático)',
    '',
  ];

  for (const s of curriculum.sources) {
    const triageLabel =
      s.kind === 'PDF_CERRADO'
        ? `[PDF CERRADO — Adjuntar en ${s.unitIds.join(', ') || 'sesión'}]`
        : '[AUTO-IA — Web / Dominio Público / Ley]';
    const warning = s.replicationWarning ? ` | Nota empírica: ${s.replicationWarning}` : '';
    lines.push(`- [${s.id}] ${triageLabel} ${s.authorYear} - ${s.title}: ${s.scopeNote}${warning}${s.url ? ` | Obra: ${s.url}` : ''}`);
  }

  lines.push('', '## Inventario Atómico Completo (Sin Recortes)', '');

  for (const b of curriculum.blocks) {
    const srcTags = b.sourceIds.map((id) => `[${id}]`).join(', ');
    const zoomTag = b.isZoomInjected ? ' [Inyectado por Zoom Micro-Curricular]' : '';
    lines.push(`- ${b.id}. ${b.title}${zoomTag}: ${b.competencies} (Fuente: ${srcTags} | Eje: ${b.axis})`);
  }

  lines.push('', '## Grafo de Unidades (DAG Estricto de Dependencia Real)', '');

  curriculum.units.forEach((u, index) => {
    const { closedPdfs, autoAi } = getUnitSources(u.id, curriculum.sources, curriculum.blocks);
    const pdfStr = closedPdfs.length > 0 ? closedPdfs.map((s) => s.id).join(', ') : 'Ninguno';
    const autoStr = autoAi.length > 0 ? autoAi.map((s) => s.id).join(', ') : 'Ninguno';
    const prereqStr = u.prerequisites.length > 0 ? u.prerequisites.join(', ') : 'Ninguno';
    lines.push(
      `${index + 1}. ${u.id} - ${u.title} [Cubre: ${u.blockIds.join(', ')}] [PDFs a subir: ${pdfStr} | Auto-IA: ${autoStr}] | Prerrequisitos: ${prereqStr} | Entregable externo: ${u.deliverable} | Estado: ${u.status}`
    );
  });

  lines.push('', '## Deuda Conceptual y Estado Exacto de Sesión', '');

  const activePlaneLabel = PLANE_LABELS[curriculum.activePlane] ?? 'Intuición';
  lines.push(
    `- Bloque activo actual: ${curriculum.activeUnitId} - ${curriculum.activeBlockId} (Plano ${curriculum.activePlane}: ${activePlaneLabel}).`
  );
  lines.push(
    `- Archivos literales cargados en sesión: ${
      curriculum.loadedPdfIds.length > 0 ? curriculum.loadedPdfIds.join(', ') : 'Ninguno adjuntado aún (modo verificación viva / síntesis).'
    }`
  );

  const openDebts = curriculum.debts.filter((d) => !d.resolved);
  if (openDebts.length === 0) {
    lines.push('- Deudas o simplificaciones pendientes: Ninguna.');
  } else {
    lines.push(
      `- Deudas o simplificaciones pendientes: ${openDebts
        .map((d) => `${d.description} (${d.blockId} → ${d.targetResolution})`)
        .join('; ')}.`
    );
  }

  lines.push('', `- Turnos del estudio activo: ${curriculum.turnCount}.`);
  if (curriculum.epistemicBoundaryNote) lines.push('', `- Límite epistémico: ${curriculum.epistemicBoundaryNote}`);
  if (!includeSnapshot) return lines.join('\n');
  const snapshot = new TextEncoder().encode(JSON.stringify(curriculum));
  const binary = Array.from(snapshot, byte => String.fromCharCode(byte)).join('');
  lines.push('', `<!-- skill-atlas-state-v1\n${btoa(binary)}\n-->`);

  return lines.join('\n');
}

export type HandoffKind = 'blind_exam' | 'continue' | 'refresh' | 'cumulative_audit';

/**
 * Generates the exact one-click copiable autopilot handoff prompt (Compuertas A & B, Step 4 & 5).
 */
export function generateHandoffPrompt(
  curriculum: Curriculum,
  kind: HandoffKind,
  targetUnitId?: string
): string {
  const unitId = targetUnitId || curriculum.activeUnitId || curriculum.units[0]?.id || 'U1';
  const unit = curriculum.units.find((u) => u.id === unitId);
  const { closedPdfs, autoAi } = getUnitSources(unitId, curriculum.sources, curriculum.blocks);
  const mode = kind === 'blind_exam' ? 'exam' : kind === 'cumulative_audit' ? 'cumulative' : 'study';
  const sameUnit = unitId === curriculum.activeUnitId;
  const handoffState: Curriculum = {
    ...curriculum,
    activeUnitId: unitId,
    activeBlockId: sameUnit ? curriculum.activeBlockId : unit?.blockIds[0] ?? curriculum.activeBlockId,
    activePlane: sameUnit ? curriculum.activePlane : 1,
    learning: { mode, handoff: kind, history: [], projectConfirmed: curriculum.learning?.projectConfirmed },
  };
  const masterMd = generateMasterMarkdown(handoffState, false);

  const closedList =
    closedPdfs.length > 0
      ? closedPdfs.map((s) => `[${s.id}] ${s.authorYear} - ${s.title}`).join('; ')
      : 'Ningún PDF cerrado requerido para esta unidad';
  const autoList =
    autoAi.length > 0
      ? autoAi.map((s) => `[${s.id}] ${s.title}`).join('; ')
      : 'Verificación web / código en vivo';

  if (kind === 'blind_exam') {
    return `@aprendizaje-sin-huecos
[AUTOPILOTO: EXAMEN CIEGO DE UNIDAD ${unitId}]
Actúa en Modo Examinador Independiente en frío (sin historial previo ni pistas).
1. Audita de forma adversarial mi Entregable Externo de ${unitId} al final (contrasta contra PDFs primarios adjuntos y verificación viva web/código; caza clichés sintéticos, afirmaciones sin prueba, errores matemáticos o fisuras lógicas).
2. Evalúame de todos los bloques de ${unitId} con las 3 pruebas obligatorias: Precisión Feynman (cero analogías), Transferencia inédita y Detección de fallo sutil.
3. Si apruebo todo sin huecos, actualiza el Archivo Maestro marcando ${unitId} como validada y entrégame el prompt exacto de un clic para el siguiente chat limpio (indicando qué PDFs cerrados arrastrar para la siguiente unidad).

${masterMd}

ARCHIVOS CERRADOS DE ${unitId} A ARRASTRAR A ESTE CHAT (100% fidelidad literal):
- Arrastra aquí antes de enviar: ${closedList}.
- NO subir (verificados en vivo por la IA): ${autoList}.

MI ENTREGABLE DE ${unitId} (${unit?.deliverable ?? 'Entregable externo'}):
[Pega o adjunta aquí tu entregable antes de enviar]`;
  }

  if (kind === 'cumulative_audit') {
    const validated = curriculum.units.filter((u) => u.status === 'validada');
    const validatedIds = validated.map(u => u.id);
    const rangeLabel = validatedIds.length > 0 ? `${validatedIds[0]}-${validatedIds[validatedIds.length - 1]}` : 'U1-U3';
    return `@aprendizaje-sin-huecos
[AUTOPILOTO: EXAMEN ACUMULATIVO Y AUDITORÍA DE UNIDADES ${rangeLabel}]
Actúa en Modo Corte de Retención y Auditoría Global-First en frío.
1. Lanza 2 casos transversales inéditos que crucen conceptos de las unidades validadas (${validatedIds.join(', ') || rangeLabel}).
2. Contrasta mediante búsqueda web en inglés lo validado frente a programas y exámenes actuales del Eje 1 (Académico) y Eje 2 (Élite Profesional).
3. Entrega diagnóstico en tres bloques: Dominio equivalente a la élite global, Nivel solo operativo (teoría por reforzar) y Horas de vuelo / práctica externa pendiente.

${masterMd}

ARCHIVOS CERRADOS DE LAS UNIDADES EVALUADAS A ARRASTRAR A ESTE CHAT:
${validated.map(candidate => {
    const files = getUnitSources(candidate.id, curriculum.sources, curriculum.blocks).closedPdfs;
    return `- ${candidate.id}: ${files.map(source => `[${source.id}] ${source.authorYear} - ${source.title}`).join('; ') || 'Ninguno'}.`;
  }).join('\n')}
- Las fuentes abiertas se verifican en vivo.`;
  }

  const headerTag =
    kind === 'refresh'
      ? `[AUTOPILOTO: CONTINUAR ESTUDIO — REFRESCO DE VENTANA ${unitId} - ${curriculum.activeBlockId}]`
      : `[AUTOPILOTO: CONTINUAR ESTUDIO -> INICIAR ${unitId} - ${unit?.blockIds[0] ?? 'B01'}]`;

  return `@aprendizaje-sin-huecos
${headerTag}
Ayúdame a estudiar «${unit?.title ?? unitId}». Empieza con un ejemplo concreto y explica los términos nuevos. Usa las fuentes de este mapa, distingue sus límites y termina con un micro-reto. Si tienes Aprendizaje Sin Huecos, sigue sus cuatro planos y sus reglas de continuidad.

${masterMd}

ARCHIVOS CERRADOS DE ${unitId} A ARRASTRAR A ESTE CHAT:
- Arrastra aquí antes de enviar: ${closedList}.
- NO subir (verificados en vivo por la IA): ${autoList}.`;
}

/**
 * Parses a pasted Markdown Archivo Maestro into a valid Curriculum structure.
 * Returns { ok: true, curriculum } or { ok: false, error }.
 */
export function parseMasterMarkdown(
  rawMd: string,
  ownerId = 'local-user'
): { ok: true; curriculum: Curriculum } | { ok: false; error: string } {
  const md = rawMd.trim();
  if (!md) {
    return { ok: false, error: 'El Archivo Maestro está vacío. Pega un documento Markdown válido.' };
  }
  if (md.startsWith('{')) {
    try {
      const file = JSON.parse(md);
      if (file.format !== 'skill-atlas' || file.version !== 1) return { ok: false, error: 'Esta versión del archivo de mapa no es compatible.' };
      return { ok: true, curriculum: { ...readCurriculum(file.map), ownerId } };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'El archivo del mapa no es válido.' };
    }
  }
  if (md.includes('<!-- skill-atlas-state-v1')) {
    try {
      const encoded = md.match(/<!-- skill-atlas-state-v1\s+([A-Za-z0-9+/=]+)\s+-->/)?.[1];
      if (!encoded) return { ok: false, error: 'El estado del Archivo Maestro está incompleto.' };
      const content = new TextDecoder().decode(Uint8Array.from(atob(encoded), character => character.charCodeAt(0)));
      const restored = readCurriculum(JSON.parse(content));
      const visibleTitle = md.match(/^#\s+Archivo Maestro:\s*(.+)$/m)?.[1]?.trim();
      return { ok: true, curriculum: { ...restored, title: visibleTitle || restored.title, ownerId } };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'El estado del Archivo Maestro no es válido.' };
    }
  }

  const titleMatch = md.match(/^#\s+Archivo Maestro:\s*(.+)$/m) || md.match(/^#\s+(.+)$/m);
  if (!titleMatch) {
    return {
      ok: false,
      error: 'No se encontró un encabezado "# Archivo Maestro: [Disciplina]" válido.',
    };
  }

  const title = titleMatch[1].trim().slice(0, 180);
  const extractMeta = (label: string) => {
    const regex = new RegExp(`-\\s*\\*\\*${label}\\*\\*:\\s*(.+)`, 'i');
    return md.match(regex)?.[1]?.trim() ?? '';
  };

  const academicAxis = extractMeta('Canon Eje Académico Global') || 'Pendiente de auditoría académica';
  const eliteAxis = extractMeta('Canon Eje Élite Profesional') || 'Pendiente de auditoría profesional';
  const frontierAxis = extractMeta('Canon Eje Frontera y Contra-Canon Empírico') || 'Pendiente de auditoría de frontera';
  const projectContext = extractMeta('Proyecto / Caso Real Transversal') || 'Por definir en U1 - B01';

  // Parse sources
  const sources: PrimarySource[] = [];
  const sourceRegex = /^-\s*\[(L\d+)\]\s*\[(PDF CERRADO|AUTO-IA)[^\]]*\]\s*([^:]+):\s*(.+)$/gim;
  let sMatch: RegExpExecArray | null;
  while ((sMatch = sourceRegex.exec(md)) !== null) {
    const id = sMatch[1].toUpperCase();
    const kind = sMatch[2].toUpperCase().includes('PDF') ? 'PDF_CERRADO' : 'AUTO_IA';
    const rawHeader = sMatch[3].trim();
    const [authorYear, ...restTitle] = rawHeader.split(' - ');
    const unitMentions = Array.from(sMatch[0].matchAll(/\b(U\d+)\b/g)).map((m) => m[1]);
    sources.push({
      id,
      kind,
      authorYear: authorYear.trim(),
      title: restTitle.join(' - ').trim() || authorYear.trim(),
      scopeNote: sMatch[4].split(/ \| Obra: /)[0].trim(),
      url: sMatch[4].match(/ \| Obra: (https?:\/\/\S+)/)?.[1],
      unitIds: Array.from(new Set(unitMentions)),
    });
  }

  // Parse units
  const units: CurriculumUnit[] = [];
  const unitRegex =
    /^\d+\.\s*(U\d+)\s*-\s*([^\[\|]+)\[Cubre:\s*([^\]]+)\].*?Prerrequisitos:\s*([^\|]+)\|\s*Entregable externo:\s*([^\|]+)\|\s*Estado:\s*(\S+)/gim;
  let uMatch: RegExpExecArray | null;
  while ((uMatch = unitRegex.exec(md)) !== null) {
    const id = uMatch[1].toUpperCase();
    const blockIds = uMatch[3]
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^B\d+$/i.test(s));
    const rawPrereqs = uMatch[4].trim();
    const prerequisites =
      rawPrereqs.toLowerCase() === 'ninguno'
        ? []
        : rawPrereqs
            .split(',')
            .map((s) => s.trim())
            .filter((s) => /^U\d+$/i.test(s));
    const rawStatus = uMatch[6].trim().toLowerCase();
    const status =
      rawStatus.includes('valid') ? 'validada' : rawStatus.includes('curso') ? 'en_curso' : 'pendiente';
    units.push({
      id,
      title: uMatch[2].trim(),
      summary: `Unidad ${id} con ${blockIds.length} bloques atómicos.`,
      blockIds,
      prerequisites,
      deliverable: uMatch[5].trim(),
      status,
    });
  }

  // Parse blocks
  const blocks: AtomicBlock[] = [];
  const blockRegex = /^-\s*(B\d+)\.\s*([^:]+):\s*(.+)$/gim;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = blockRegex.exec(md)) !== null) {
    const id = bMatch[1].toUpperCase();
    const desc = bMatch[3].trim();
    const referencedSources = Array.from(desc.matchAll(/\[(L\d+)\]/gi)).map((m) => m[1].toUpperCase());
    const owningUnit = units.find((u) => u.blockIds.includes(id))?.id ?? units[0]?.id ?? 'U1';
    const isCompleted = units.find((u) => u.id === owningUnit)?.status === 'validada';
    blocks.push({
      id,
      title: bMatch[2].trim(),
      competencies: desc,
      sourceIds: Array.from(new Set(referencedSources)),
      axis: desc.toLowerCase().includes('frontera') ? 'Frontera' : 'Académico',
      unitId: owningUnit,
      completedPlanes: isCompleted ? [1, 2, 3, 4] : [],
    });
  }

  if (units.length === 0) {
    return {
      ok: false,
      error: 'No se detectaron unidades en formato "1. U1 - Título [Cubre: B01...] | Prerrequisitos: ... | Entregable externo: ... | Estado: pendiente".',
    };
  }
  try {
    validateGraph({ units, blocks, sources });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'El grafo del Archivo Maestro no es válido.' };
  }

  // Ensure unitIds on sources match block references
  for (const b of blocks) {
    for (const sid of b.sourceIds) {
      const src = sources.find((s) => s.id === sid);
      if (src && !src.unitIds.includes(b.unitId)) {
        src.unitIds.push(b.unitId);
      }
    }
  }

  const cursor = md.match(/Bloque activo actual:\s*(U\d+)\s*-\s*(B\d+)\s*(?:\(Plano ([1-4]))?/i);
  const activeUnit =
    units.find(u => u.id === cursor?.[1] && u.blockIds.includes(cursor[2])) ||
    units.find((u) => u.status === 'en_curso') ||
    units.find((u) => u.status === 'pendiente') ||
    units[0];
  const activeBlockId = activeUnit.blockIds.find(id => id === cursor?.[2]) ?? activeUnit.blockIds[0];
  const activePlane = (cursor?.[2] === activeBlockId ? Number(cursor?.[3] ?? 1) : 1) as PlaneNumber;
  const listedFiles = md.match(/Archivos literales cargados en sesi[oó]n:\s*([^\n]+)/i)?.[1] ?? '';
  const loadedPdfIds = [...new Set(listedFiles.match(/\bL\d+\b/g) ?? [])].filter(id => sources.some(s => s.id === id));
  const debtText = md.match(/Deudas o simplificaciones pendientes:\s*([^\n]+)/i)?.[1] ?? '';
  const debts = [...debtText.matchAll(/([^;]+?)\s*\((B\d+)\s*→\s*([^)]+)\)/g)].filter(entry => blocks.some(b => b.id === entry[2])).map((entry, index) => ({
    id: `D${index + 1}`, description: entry[1].trim(), blockId: entry[2], targetResolution: entry[3].trim(), resolved: false,
  }));
  const now = new Date().toISOString();

  return {
    ok: true,
    curriculum: {
      id: `curr_${Date.now().toString(36)}`,
      ownerId,
      title,
      lane: 'C',
      academicAxis,
      eliteAxis,
      frontierAxis,
      projectContext,
      epistemicBoundaryNote:
        'Importado desde Archivo Maestro Markdown. Verifica las fuentes primarias antes de iniciar la unidad activa.',
      activeUnitId: activeUnit.id,
      activeBlockId,
      activePlane,
      turnCount: Number(md.match(/Turnos del estudio activo:\s*(\d+)/)?.[1] ?? 0),
      cumulativeAuditsCompleted: Number(md.match(/(\d+)\/\d+ cortes acumulativos/)?.[1] ?? 0),
      sources,
      blocks,
      units,
      debts,
      loadedPdfIds,
      createdAtIso: now,
      updatedAtIso: now,
    },
  };
}

/**
 * Defensive payload clamp synced strictly with firebase-blueprint.json limits.
 */
export function clampCurriculumPayload(c: Curriculum, ownerId: string) {
  return {
    ownerId: ownerId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128),
    title: c.title.trim().slice(0, 200) || 'Disciplina sin título',
    lane: (['A', 'B', 'C'].includes(c.lane) ? c.lane : 'C') as LaneType,
    academicAxis: c.academicAxis.slice(0, 1200),
    eliteAxis: c.eliteAxis.slice(0, 1200),
    frontierAxis: c.frontierAxis.slice(0, 1200),
    projectContext: c.projectContext.slice(0, 800),
    epistemicBoundaryNote: c.epistemicBoundaryNote.slice(0, 1200),
    activeUnitId: c.activeUnitId.slice(0, 32),
    activeBlockId: c.activeBlockId.slice(0, 32),
    activePlane: Math.min(4, Math.max(1, Math.round(c.activePlane))) as PlaneNumber,
    turnCount: Math.min(500, Math.max(0, Math.round(c.turnCount))),
    cumulativeAuditsCompleted: Math.min(100, Math.max(0, Math.round(c.cumulativeAuditsCompleted))),
    sources: c.sources,
    blocks: c.blocks,
    units: c.units,
    debts: c.debts,
    loadedPdfIds: c.loadedPdfIds,
    ...(c.level ? { level: c.level } : {}),
    ...(c.estimatedDuration ? { estimatedDuration: c.estimatedDuration } : {}),
    ...(c.verificationCitations ? { verificationCitations: c.verificationCitations } : {}),
    ...(c.research ? { research: c.research } : {}),
    ...(c.learning ? { learning: c.learning } : {}),
  };
}

export interface UnitProgressMetrics {
  completedBlocks: number;
  totalBlocks: number;
  completedPlanes: number;
  totalPlanes: number;
  percent: number;
}

/**
 * Computes real unit completion percentage from completed planes across its blocks.
 */
export function computeUnitProgress(
  unit: CurriculumUnit,
  blocks: AtomicBlock[]
): UnitProgressMetrics {
  const unitBlocks = unit.blockIds
    .map((id) => blocks.find((b) => b.id === id))
    .filter(Boolean) as AtomicBlock[];

  const totalBlocks = unit.blockIds.length;
  const totalPlanes = Math.max(1, totalBlocks * 4);

  if (unit.status === 'validada') {
    return {
      completedBlocks: totalBlocks,
      totalBlocks,
      completedPlanes: totalBlocks * 4,
      totalPlanes: totalBlocks * 4,
      percent: 100,
    };
  }

  const completedBlocks = unitBlocks.filter((b) => b.completedPlanes.length >= 4).length;
  const completedPlanes = unitBlocks.reduce(
    (sum, b) => sum + Math.min(4, b.completedPlanes.length),
    0
  );
  const percent = totalBlocks === 0 ? 0 : Math.round((completedPlanes / totalPlanes) * 100);

  return {
    completedBlocks,
    totalBlocks,
    completedPlanes,
    totalPlanes,
    percent,
  };
}

export interface AxisCoverageItem {
  axis: 'Académico' | 'Élite Profesional' | 'Frontera';
  label: string;
  completedPlanes: number;
  totalPlanes: number;
  completedBlocks: number;
  totalBlocks: number;
  percent: number;
  statusLabel: string;
}

/**
 * Computes real coverage across the 3 Global-First axes from completed planes/blocks (never fabricated).
 */
export function computeThreeAxisCoverage(blocks: AtomicBlock[]): AxisCoverageItem[] {
  const specs: Array<{ axis: 'Académico' | 'Élite Profesional' | 'Frontera'; label: string }> = [
    { axis: 'Académico', label: 'Eje Académico' },
    { axis: 'Élite Profesional', label: 'Élite Profesional' },
    { axis: 'Frontera', label: 'Frontera Viva' },
  ];

  return specs.map(({ axis, label }) => {
    const matching = blocks.filter((b) => b.axis === axis);
    const totalBlocks = matching.length;
    const totalPlanes = totalBlocks * 4;
    const completedBlocks = matching.filter((b) => b.completedPlanes.length >= 4).length;
    const completedPlanes = matching.reduce(
      (sum, b) => sum + Math.min(4, b.completedPlanes.length),
      0
    );
    const percent = totalPlanes === 0 ? 0 : Math.round((completedPlanes / totalPlanes) * 100);

    let statusLabel = 'Sin iniciar';
    if (percent >= 80) statusLabel = 'Consolidado';
    else if (percent >= 40) statusLabel = 'En progreso';
    else if (percent > 0) statusLabel = 'Inicial';

    return {
      axis,
      label,
      completedPlanes,
      totalPlanes,
      completedBlocks,
      totalBlocks,
      percent,
      statusLabel,
    };
  });
}

export interface ContextHealthMetrics {
  turnCount: number;
  maxTurns: number;
  usagePercent: number;
  remainingPercent: number;
  needsRefresh: boolean;
  statusLabel: string;
}

/**
 * Computes real session context health toward Compuerta A (15-turn window refresh).
 */
export function computeContextHealth(turnCount: number, maxTurns = 15): ContextHealthMetrics {
  const safeMax = Math.max(1, maxTurns);
  const safeTurns = Math.max(0, turnCount);
  const usagePercent = Math.min(100, Math.round((safeTurns / safeMax) * 100));
  const remainingPercent = Math.max(0, 100 - usagePercent);
  const needsRefresh = safeTurns >= safeMax;

  let statusLabel = 'Óptima';
  if (needsRefresh) statusLabel = 'Listo para salto';
  else if (usagePercent >= 70) statusLabel = 'Próximo a refresco';

  return {
    turnCount: safeTurns,
    maxTurns: safeMax,
    usagePercent,
    remainingPercent,
    needsRefresh,
    statusLabel,
  };
}

/**
 * Formats the primary library as clean APA-style bibliography text for download/copy.
 */
export function formatApaBibliography(curriculum: Curriculum): string {
  const header = [
    `Bibliografía Primaria 1:1 — ${curriculum.title}`,
    `Fuentes registradas: ${curriculum.sources.length}`,
    '',
  ];
  const entries = curriculum.sources.map((s) => {
    const kind = s.kind === 'PDF_CERRADO' ? 'PDF Cerrado' : 'AUTO-IA Verificado';
    const units = s.unitIds.length > 0 ? ` [Unidades: ${s.unitIds.join(', ')}]` : '';
    const warning = s.replicationWarning ? ` Nota empírica: ${s.replicationWarning}` : '';
    return `[${s.id}] ${s.authorYear}. ${s.title}. (${kind})${units}. ${s.scopeNote}${warning}`;
  });
  return [...header, ...entries].join('\n');
}

