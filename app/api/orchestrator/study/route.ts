import { NextRequest, NextResponse } from 'next/server';
import {
  getGeminiClient,
  extractCitations,
  extractJsonObject,
  formatGeminiError,
  ORCHESTRATOR_MODEL,
  SKILL_SYSTEM_CONSTITUTION,
} from '@/lib/gemini';
import { PLANE_LABELS, getUnitSources } from '@/lib/curriculum-engine';
import type {
  AtomicBlock,
  Curriculum,
  EpistemicTag,
  PlaneNumber,
  PrimarySource,
  StudyTurnStructured,
} from '@/lib/types';

interface StudyRequestBody {
  curriculum: Curriculum;
  userInput: string;
  triggerZoom?: boolean;
  recentTurns?: Array<{ role: 'user' | 'assistant'; text: string }>;
  attachedPdfs?: Array<{
    sourceId: string;
    fileName: string;
    mimeType: string;
    base64Data: string;
  }>;
}

interface RawAiStudyResponse {
  nextUnitId?: string;
  nextBlockId?: string;
  nextPlane?: PlaneNumber;
  markCurrentPlaneCompleted?: boolean;
  sourceAnchor: string;
  sourceMode: 'PDF literal adjunto' | 'Verificación viva' | 'Síntesis sin PDF';
  epistemicTag: EpistemicTag;
  hook: string;
  coreParagraphs: string[];
  concreteExample?: string;
  formalization?: string;
  antiErrorVaccine?: string;
  debtControl?: string;
  newDebt?: { description: string; targetResolution: string } | null;
  resolvedDebtIds?: string[];
  sideNote?: string;
  microChallenge: string;
  options: string[];
  zoomNotice?: string;
  zoomInjectedBlocks?: Array<{
    title: string;
    competencies: string;
    sourceId: string;
  }>;
  zoomInjectedSources?: Array<{
    kind: 'PDF_CERRADO' | 'AUTO_IA';
    authorYear: string;
    title: string;
    scopeNote: string;
  }>;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as StudyRequestBody;
    const { curriculum, userInput, triggerZoom, recentTurns = [], attachedPdfs = [] } = body;

    if (!curriculum || !userInput?.trim()) {
      return NextResponse.json(
        { error: 'Faltan datos del currículo o el mensaje del usuario.' },
        { status: 400 }
      );
    }

    const activeUnit =
      curriculum.units.find((u) => u.id === curriculum.activeUnitId) ?? curriculum.units[0];
    const activeBlock =
      curriculum.blocks.find((b) => b.id === curriculum.activeBlockId) ?? curriculum.blocks[0];

    if (!activeUnit || !activeBlock) {
      return NextResponse.json(
        { error: 'No se encontró una unidad o bloque activo en este Archivo Maestro.' },
        { status: 400 }
      );
    }

    const blockIdx = Math.max(0, activeUnit.blockIds.indexOf(activeBlock.id));
    const unitSources = getUnitSources(activeUnit.id, curriculum.sources, curriculum.blocks);
    const attachedSourceIds = attachedPdfs.map((p) => p.sourceId);

    const historyText = recentTurns
      .slice(-6)
      .map((t) => `${t.role === 'user' ? 'USUARIO' : 'ORQUESTADOR'}: ${t.text}`)
      .join('\n\n');

    const promptText = `CONTEXTO DEL ARCHIVO MAESTRO:
- Disciplina: ${curriculum.title}
- Proyecto Real Transversal: ${curriculum.projectContext}
- Unidad Activa: ${activeUnit.id} - ${activeUnit.title} (Bloques: ${activeUnit.blockIds.join(', ')})
- Bloque Activo: ${activeBlock.id} (${blockIdx + 1} de ${activeUnit.blockIds.length}) — ${activeBlock.title}
- Competencias del bloque: ${activeBlock.competencies}
- Plano actual: Plano ${curriculum.activePlane} de 4 (${PLANE_LABELS[curriculum.activePlane]})
- Fuentes de la unidad:
  * PDFs cerrados: ${unitSources.closedPdfs.map((s) => `[${s.id}] ${s.authorYear} - ${s.title}`).join('; ') || 'Ninguno'}
  * Auto-IA: ${unitSources.autoAi.map((s) => `[${s.id}] ${s.authorYear} - ${s.title}`).join('; ') || 'Ninguno'}
- PDFs adjuntados literalmente en este turno: ${attachedSourceIds.length > 0 ? attachedSourceIds.join(', ') : 'Ninguno'}
- Deudas conceptuales abiertas: ${
      curriculum.debts
        .filter((d) => !d.resolved)
        .map((d) => `[${d.id}] ${d.description} (${d.targetResolution})`)
        .join('; ') || 'Ninguna'
    }

${
  triggerZoom
    ? `EJECUTA ZOOM MICRO-CURRICULAR AUTO-CURATIVO sobre ${activeUnit.id} (${activeUnit.title}): busca en inglés temario avanzado y bibliografía de esta unidad exacta. Si detectas alguna laguna crítica real no cubierta en los bloques actuales, inclúyela en zoomInjectedBlocks / zoomInjectedSources y avisa en 1 línea en zoomNotice. Si ya está cubierta, deja zoomNotice vacío.`
    : ''
}

HISTORIAL RECIENTE DE LA SESIÓN:
${historyText || '(Inicio de sesión)'}

ENTRADA DEL USUARIO (puede ser respuesta al micro-reto o comando de una palabra: simple, tecnico, ejemplo, mapa, examen, sigue):
"${userInput.trim()}"

Devuelve ÚNICAMENTE un bloque JSON válido (\`\`\`json ... \`\`\`) con esta estructura exacta (respetando estrictamente párrafos de máximo 2-3 líneas, ADHD-proof, concreto antes que abstracto, y micro-reto de 15-30s):
{
  "nextUnitId": "${activeUnit.id}",
  "nextBlockId": "${activeBlock.id}",
  "nextPlane": ${curriculum.activePlane},
  "markCurrentPlaneCompleted": true | false,
  "sourceAnchor": "[L##] Autor - Obra, Cap./Sección",
  "sourceMode": "${attachedSourceIds.length > 0 ? 'PDF literal adjunto' : 'Verificación viva'}",
  "epistemicTag": "Consenso empírico" | "Heurística de oficio" | "Simplificación temporal" | "Debate / Replicación cuestionada",
  "hook": "Gancho utilitario de 1-2 líneas sobre el problema real que resuelve",
  "coreParagraphs": [
    "Párrafo 1 (máximo 2-3 líneas, una sola idea nuclear, términos clave con inglés entre paréntesis)",
    "Párrafo 2 (máximo 2-3 líneas, feedback directo si el usuario respondió al reto)"
  ],
  "concreteExample": "Caso tangible o ejemplo numérico anclado al Proyecto Real Transversal (2-3 líneas)",
  "formalization": "Fórmula, mecanismo exacto, definición formal o regla legal verificada (opcional si aplica)",
  "antiErrorVaccine": "Vacuna anti-error de 1-2 líneas: error típico del oficio que evita",
  "debtControl": "Estado de simplificaciones temporales (o 'Sin deuda conceptual abierta en este plano')",
  "newDebt": null,
  "resolvedDebtIds": [],
  "sideNote": "Opcional: solo si el usuario hizo una pregunta tangencial (máximo 4 líneas)",
  "microChallenge": "Micro-reto activo de 15-30 segundos (PROHIBIDO preguntar '¿Lo has entendido?')",
  "options": [
    "1. Opción concreta 1",
    "2. Opción concreta 2",
    "3. Opción concreta 3"
  ],
  "zoomNotice": "",
  "zoomInjectedBlocks": [],
  "zoomInjectedSources": []
}

REGLAS DE AVANCE:
- Si el usuario escribió "sigue" o respondió correctamente al micro-reto, marca "markCurrentPlaneCompleted": true y avanza "nextPlane" (1->2->3->4; si ya completó Plano 4 y queda otro bloque en ${activeUnit.id}, pasa al siguiente bloque en Plano 1).
- Si escribió "simple", simplifica la explicación actual en analogía concreta y mantén el plano actual.
- Si escribió "tecnico", eleva el rigor formal/matemático con terminología primaria en inglés.
- Si escribió "ejemplo", entrega un nuevo caso concreto aplicado a su Proyecto Real Transversal.`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    // Attach up to 2 literal PDFs (bounded payload) for verbatim reading
    for (const pdf of attachedPdfs.slice(0, 2)) {
      if (pdf.base64Data && pdf.base64Data.length < 12_000_000) {
        parts.push({
          inlineData: {
            mimeType: pdf.mimeType || 'application/pdf',
            data: pdf.base64Data,
          },
        });
      }
    }
    parts.push({ text: promptText });

    const ai = getGeminiClient(req.headers.get('authorization'));
    const response = await ai.models.generateContent({
      model: ORCHESTRATOR_MODEL,
      contents: { parts },
      config: {
        systemInstruction: SKILL_SYSTEM_CONSTITUTION,
        tools: [{ googleSearch: {} }],
      },
    });

    const parsed = extractJsonObject<RawAiStudyResponse>(response.text ?? '');
    const citations = extractCitations(response);

    const nextUnitId = parsed.nextUnitId || activeUnit.id;
    const targetUnit = curriculum.units.find((u) => u.id === nextUnitId) ?? activeUnit;
    const nextBlockId = parsed.nextBlockId || activeBlock.id;
    const nextPlane = ([1, 2, 3, 4].includes(Number(parsed.nextPlane))
      ? Number(parsed.nextPlane)
      : curriculum.activePlane) as PlaneNumber;
    const nextBlockIdx = Math.max(0, targetUnit.blockIds.indexOf(nextBlockId));

    const turn: StudyTurnStructured = {
      id: `turn_${Date.now().toString(36)}`,
      role: 'assistant',
      unitId: targetUnit.id,
      blockId: nextBlockId,
      blockIndexInUnit: nextBlockIdx + 1,
      totalBlocksInUnit: Math.max(1, targetUnit.blockIds.length),
      plane: nextPlane,
      planeLabel: PLANE_LABELS[nextPlane],
      sourceAnchor: parsed.sourceAnchor || `[${activeBlock.sourceIds[0] ?? 'L01'}] Fuente primaria`,
      sourceMode: parsed.sourceMode || (attachedSourceIds.length > 0 ? 'PDF literal adjunto' : 'Verificación viva'),
      epistemicTag: parsed.epistemicTag || 'Consenso empírico',
      hook: parsed.hook || 'Pieza conceptual aplicada a tu caso real.',
      coreParagraphs:
        Array.isArray(parsed.coreParagraphs) && parsed.coreParagraphs.length > 0
          ? parsed.coreParagraphs
          : ['Continuamos con el plano activo del bloque.'],
      concreteExample: parsed.concreteExample,
      formalization: parsed.formalization,
      antiErrorVaccine: parsed.antiErrorVaccine,
      debtControl: parsed.debtControl,
      sideNote: parsed.sideNote || undefined,
      microChallenge:
        parsed.microChallenge ||
        'Aplica este concepto en una decisión de 2 líneas sobre tu proyecto transversal.',
      options:
        Array.isArray(parsed.options) && parsed.options.length > 0
          ? parsed.options
          : ['1. Responder el micro-reto', '2. Pedir ejemplo concreto', '3. Avanzar al siguiente plano'],
      zoomNotice: parsed.zoomNotice || undefined,
      citations,
      createdAtIso: new Date().toISOString(),
    };

    // Build optional Zoom injections cleanly
    const addedSources: PrimarySource[] = [];
    const addedBlocks: AtomicBlock[] = [];
    if (Array.isArray(parsed.zoomInjectedSources) && parsed.zoomInjectedSources.length > 0) {
      let nextSrcNum = curriculum.sources.length + 1;
      for (const s of parsed.zoomInjectedSources.slice(0, 3)) {
        addedSources.push({
          id: `L${String(nextSrcNum++).padStart(2, '0')}`,
          kind: s.kind === 'PDF_CERRADO' ? 'PDF_CERRADO' : 'AUTO_IA',
          authorYear: s.authorYear || 'Zoom Micro-Curricular',
          title: s.title,
          scopeNote: s.scopeNote,
          unitIds: [activeUnit.id],
        });
      }
    }
    if (Array.isArray(parsed.zoomInjectedBlocks) && parsed.zoomInjectedBlocks.length > 0) {
      let nextBlkNum = curriculum.blocks.length + 1;
      for (const b of parsed.zoomInjectedBlocks.slice(0, 3)) {
        addedBlocks.push({
          id: `B${String(nextBlkNum++).padStart(2, '0')}`,
          title: b.title,
          competencies: b.competencies,
          sourceIds: [b.sourceId || addedSources[0]?.id || curriculum.sources[0]?.id || 'L01'],
          axis: 'Frontera',
          unitId: activeUnit.id,
          completedPlanes: [],
          isZoomInjected: true,
        });
      }
    }

    return NextResponse.json({
      turn,
      stateDelta: {
        nextUnitId: targetUnit.id,
        nextBlockId,
        nextPlane,
        markCurrentPlaneCompleted: Boolean(parsed.markCurrentPlaneCompleted),
        completedBlockId: activeBlock.id,
        completedPlane: curriculum.activePlane,
        newDebt: parsed.newDebt ?? null,
        resolvedDebtIds: Array.isArray(parsed.resolvedDebtIds) ? parsed.resolvedDebtIds : [],
        addedSources,
        addedBlocks,
      },
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return NextResponse.json({ error: formatted.message }, { status: formatted.status });
  }
}
