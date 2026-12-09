import { NextRequest, NextResponse } from 'next/server';
import {
  extractCitations,
  extractJsonObject,
  formatGeminiError,
  generateVerifiedMapContent,
  getGeminiClient,
  MAP_GENERATOR_SYSTEM_INSTRUCTION,
} from '@/lib/gemini';
import { auditZeroOrphans, detectInputLane } from '@/lib/curriculum-engine';
import { isAllowedCoverUrl, lookupBookCoverUrl } from '@/lib/book-covers';
import type { AtomicBlock, Curriculum, CurriculumUnit, LaneType, PrimarySource } from '@/lib/types';

interface CreateCurriculumPayload {
  topic: string;
  explicitLane?: LaneType;
  projectContext?: string;
}

interface RawAiCurriculum {
  title: string;
  lane: LaneType;
  level?: string;
  estimatedDuration?: string;
  academicAxis: string;
  eliteAxis: string;
  frontierAxis: string;
  projectContext: string;
  epistemicBoundaryNote: string;
  sources: PrimarySource[];
  blocks: AtomicBlock[];
  units: CurriculumUnit[];
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as CreateCurriculumPayload;
    const topic = (body.topic ?? '').trim();

    if (!topic) {
      return NextResponse.json(
        { error: 'Escribe al menos una palabra, concepto o disciplina para iniciar la triangulación Global-First.' },
        { status: 400 }
      );
    }

    const detected = detectInputLane(topic, body.explicitLane);
    const ai = getGeminiClient(req.headers.get('authorization'));

    const laneGuidance =
      detected.lane === 'A'
        ? 'Carril A (Micro-tema, 2-5 min): diseña 1 unidad con 2-3 bloques atómicos ultra-enfocados y 2-3 fuentes primarias exactas.'
        : detected.lane === 'B'
          ? 'Carril B (Tema medio, 15-30 min): diseña 2-3 unidades en DAG con 5-8 bloques atómicos y 4-6 fuentes primarias exactas.'
          : 'Carril C (Disciplina u oficio completo): ejecuta Triangulación Global en 2 Oleadas (Oleada 1: Top 1-3 Académico mundial con códigos reales, Élite Profesional internacional, Frontera State of the Art; Oleada 2: Barrido Adversarial Red-Team de micro-artesanía base, contra-canon empírico, captura de realidad sin sesgo y comercialización/regulación dual). Diseña entre 5 y 7 unidades en un DAG ESTRICTO con ramas paralelas reales (NO fila india lineal) y 14-20 bloques atómicos de alto detalle técnico cubriendo las 7 dimensiones obligatorias, con 7-12 fuentes primarias exactas (sin bloques huérfanos).';

    const prompt = `El usuario solicita aprender: "${topic}".
Carril seleccionado: ${detected.lane}. ${laneGuidance}
${body.projectContext ? `Proyecto real transversal indicado por el usuario: ${body.projectContext}` : ''}

Usa búsqueda web en inglés (Google Search) para verificar syllabi reales (códigos reales de universidades Top 1-3 mundial), certificaciones/escuelas de élite, papers State of the Art y notas de replicación empírica.

Devuelve ÚNICAMENTE un bloque JSON válido (envuelto en \`\`\`json ... \`\`\`) con esta estructura exacta:
{
  "title": "Nombre completo de la disciplina y ramas cubiertas en español",
  "lane": "${detected.lane}",
  "level": "Fundamentos" | "Intermedio" | "Avanzado",
  "estimatedDuration": "Duración estimada realista, ej: 8 semanas o 12 semanas",
  "academicAxis": "Universidades Top 1-3 mundial auditadas con códigos reales de asignaturas",
  "eliteAxis": "Escuelas de oficio, institutos técnicos y certificaciones globales auditadas",
  "frontierAxis": "Evidencia científica moderna, contra-canon empírico y sistemas State of the Art",
  "projectContext": "Propuesta concreta de proyecto real transversal para anclar los entregables",
  "epistemicBoundaryNote": "En 2 líneas: qué separa en esta disciplina la evidencia experimental replicada de la tradición profesional",
  "sources": [
    {
      "id": "L01",
      "kind": "PDF_CERRADO" | "AUTO_IA",
      "authorYear": "Autor (Año)",
      "title": "Título exacto de monografía, paper o código legal",
      "scopeNote": "Qué bloques respalda",
      "replicationWarning": "Opcional: advertencia si un clásico fue matizado por evidencia posterior",
      "unitIds": ["U1"]
    }
  ],
  "blocks": [
    {
      "id": "B01",
      "title": "Título técnico conciso",
      "competencies": "Competencias concretas, herramientas, métricas y terminología en inglés",
      "sourceIds": ["L01"],
      "axis": "Académico" | "Élite Profesional" | "Frontera",
      "unitId": "U1",
      "completedPlanes": []
    }
  ],
  "units": [
    {
      "id": "U1",
      "title": "Título de la unidad",
      "summary": "Resumen operativo de 1-2 líneas",
      "shortSummary": "Resumen ultra-breve de 4-7 palabras (máximo 52 caracteres) que quepa en la tarjeta sin cortarse",
      "blockIds": ["B01", "B02"],
      "prerequisites": [],
      "deliverable": "Activo externo verificable con estructura exacta",
      "status": "en_curso"
    }
  ]
}

REGLAS CRÍTICAS DEL JSON:
- La unidad U1 debe tener "status": "en_curso" y "prerequisites": []. El resto "status": "pendiente".
- En Carril C, incluye al menos una bifurcación paralela real en el DAG (por ejemplo U2 y U3 dependiendo solo de U1, convergiendo en U4).
- CERO bloques huérfanos: cada "sourceIds" en "blocks" debe corresponder a un "id" existente en "sources".
- Máximo 2-4 fuentes PDF_CERRADO por unidad; todo estándar abierto, paper público o ley va como AUTO_IA.`;

    const response = await generateVerifiedMapContent(
      ai,
      prompt,
      MAP_GENERATOR_SYSTEM_INSTRUCTION
    );

    const text = response.text ?? '';
    const parsed = extractJsonObject<RawAiCurriculum>(text);
    const citations = extractCitations(response);

    // Defensive normalization & zero-orphan repair + real book cover enrichment
    const rawSources: PrimarySource[] = (parsed.sources ?? []).map((s, idx) => ({
      id: s.id || `L${String(idx + 1).padStart(2, '0')}`,
      kind: s.kind === 'PDF_CERRADO' ? 'PDF_CERRADO' : 'AUTO_IA',
      authorYear: s.authorYear || 'Referencia primaria',
      title: s.title || 'Fuente canónica',
      scopeNote: s.scopeNote || 'Respalda bloques clave de la disciplina.',
      replicationWarning: s.replicationWarning || undefined,
      unitIds: Array.isArray(s.unitIds) ? s.unitIds : ['U1'],
      url: s.url || undefined,
      coverUrl: isAllowedCoverUrl(s.coverUrl) ? s.coverUrl : undefined,
    }));

    const sources: PrimarySource[] = await Promise.all(
      rawSources.map(async (s) => {
        if (s.coverUrl) return s;
        const resolved = await lookupBookCoverUrl(s.title, s.authorYear);
        return resolved ? { ...s, coverUrl: resolved } : s;
      })
    );

    const units: CurriculumUnit[] = (parsed.units ?? []).map((u, idx) => ({
      id: u.id || `U${idx + 1}`,
      title: u.title || `Unidad ${idx + 1}`,
      summary: u.summary || 'Unidad estructurada del programa.',
      shortSummary: u.shortSummary?.trim() || undefined,
      blockIds: Array.isArray(u.blockIds) ? u.blockIds : [],
      prerequisites: idx === 0 ? [] : Array.isArray(u.prerequisites) ? u.prerequisites : ['U1'],
      deliverable: u.deliverable || 'Entregable verificable aplicado al proyecto transversal.',
      status: idx === 0 ? 'en_curso' : 'pendiente',
    }));

    const validSourceIds = new Set(sources.map((s) => s.id));
    const fallbackSourceId = sources[0]?.id ?? 'L01';
    const blocks: AtomicBlock[] = (parsed.blocks ?? []).map((b, idx) => {
      const cleanedSources = (b.sourceIds ?? []).filter((sid) => validSourceIds.has(sid));
      return {
        id: b.id || `B${String(idx + 1).padStart(2, '0')}`,
        title: b.title || `Bloque ${idx + 1}`,
        competencies: b.competencies || '',
        sourceIds: cleanedSources.length > 0 ? cleanedSources : [fallbackSourceId],
        axis: b.axis === 'Frontera' || b.axis === 'Élite Profesional' ? b.axis : 'Académico',
        unitId: b.unitId || units[0]?.id || 'U1',
        completedPlanes: [],
      };
    });

    // Ensure unit.blockIds are synced with blocks
    for (const u of units) {
      if (u.blockIds.length === 0) {
        u.blockIds = blocks.filter((b) => b.unitId === u.id).map((b) => b.id);
      }
    }

    const orphanCheck = auditZeroOrphans(blocks, sources);
    const now = new Date().toISOString();

    const defaultLevel =
      detected.lane === 'A' ? 'Fundamentos' : detected.lane === 'B' ? 'Intermedio' : 'Avanzado';
    const defaultDuration =
      detected.lane === 'A'
        ? '1 semana'
        : detected.lane === 'B'
          ? '4 semanas'
          : `${Math.max(6, units.length * 2)} semanas`;

    const curriculum: Curriculum = {
      id: `curr_${Date.now().toString(36)}`,
      ownerId: 'local-user',
      title: parsed.title || topic,
      lane: detected.lane,
      level: parsed.level?.trim() || defaultLevel,
      estimatedDuration: parsed.estimatedDuration?.trim() || defaultDuration,
      academicAxis: parsed.academicAxis || 'Auditado vía búsqueda web Global-First',
      eliteAxis: parsed.eliteAxis || 'Auditado vía estándares profesionales globales',
      frontierAxis: parsed.frontierAxis || 'Auditado vía literatura State of the Art',
      projectContext:
        body.projectContext?.trim() ||
        parsed.projectContext ||
        'Pendiente de fijar en el micro-reto de U1 - B01.',
      epistemicBoundaryNote:
        parsed.epistemicBoundaryNote ||
        'Separa las demostraciones formales y resultados replicados de las heurísticas operativas del oficio.',
      activeUnitId: units[0]?.id || 'U1',
      activeBlockId: units[0]?.blockIds[0] || blocks[0]?.id || 'B01',
      activePlane: 1,
      turnCount: 0,
      cumulativeAuditsCompleted: 0,
      sources,
      blocks,
      units,
      debts: [],
      loadedPdfIds: [],
      createdAtIso: now,
      updatedAtIso: now,
    };

    return NextResponse.json({
      curriculum,
      citations,
      orphanCheck,
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return NextResponse.json({ error: formatted.message }, { status: formatted.status });
  }
}
