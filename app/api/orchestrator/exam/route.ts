import { NextRequest, NextResponse } from 'next/server';
import {
  getGeminiClient,
  extractCitations,
  extractJsonObject,
  formatGeminiError,
  ORCHESTRATOR_MODEL,
  SKILL_SYSTEM_CONSTITUTION,
} from '@/lib/gemini';
import { getUnitSources } from '@/lib/curriculum-engine';
import type { Curriculum, ExamTurnStructured } from '@/lib/types';

interface ExamRequestBody {
  curriculum: Curriculum;
  mode: 'exam' | 'cumulative';
  unitId: string;
  deliverableText?: string;
  userAnswer: string;
  examOnlyHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
  attachedPdfs?: Array<{
    sourceId: string;
    fileName: string;
    mimeType: string;
    base64Data: string;
  }>;
}

interface RawAiExamResponse {
  content: string;
  verdict: 'none' | 'APROBADO' | 'BLOQUEADO';
  rubricChecks?: {
    deliverableAudit: string;
    feynmanPrecision: string;
    unseenTransfer: string;
    subtleFlawDetection: string;
  };
  cumulativeDiagnosis?: {
    globalEliteMastery: string;
    operationalOnly: string;
    flightHoursPending: string;
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ExamRequestBody;
    const {
      curriculum,
      mode,
      unitId,
      deliverableText = '',
      userAnswer,
      examOnlyHistory = [],
      attachedPdfs = [],
    } = body;

    if (!curriculum || !userAnswer?.trim()) {
      return NextResponse.json(
        { error: 'Debes proporcionar una respuesta o iniciar el examen ciego.' },
        { status: 400 }
      );
    }

    const targetUnit =
      curriculum.units.find((u) => u.id === unitId) ??
      curriculum.units.find((u) => u.id === curriculum.activeUnitId) ??
      curriculum.units[0];

    if (!targetUnit) {
      return NextResponse.json({ error: 'Unidad de examen no encontrada.' }, { status: 404 });
    }

    const unitBlocks = curriculum.blocks.filter((b) => targetUnit.blockIds.includes(b.id));
    const unitSources = getUnitSources(targetUnit.id, curriculum.sources, curriculum.blocks);
    const validatedUnits = curriculum.units.filter((u) => u.status === 'validada');

    // CRITICAL SKILL RULE (Compuerta B): NEVER inject study session history into the blind examiner!
    const isolatedHistoryText = examOnlyHistory
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'EXAMINANDO' : 'EXAMINADOR'}: ${m.text}`)
      .join('\n\n');

    const promptText =
      mode === 'cumulative'
        ? `MODO: [AUTOPILOTO: EXAMEN ACUMULATIVO Y AUDITORÍA DE PUNTOS CIEGOS]
Actúas en un chat completamente virgen e independiente (cero historial de estudio).
Disciplina: ${curriculum.title}
Eje Académico Global: ${curriculum.academicAxis}
Eje Élite Profesional: ${curriculum.eliteAxis}
Unidades validadas hasta ahora: ${validatedUnits.map((u) => `${u.id} (${u.title})`).join(', ') || targetUnit.id}

HISTORIAL EXCLUSIVO DE ESTE EXAMEN ACUMULATIVO:
${isolatedHistoryText || '(Primer turno del examen acumulativo)'}

MENSAJE DEL EXAMINANDO:
"${userAnswer.trim()}"

Instrucciones:
- Si es el primer turno (o faltan respuestas), lanza 2 casos transversales inéditos que crucen conceptos de las unidades validadas. Usa verdict: "none".
- Cuando el examinando responda a ambos casos, contrasta mediante búsqueda web en inglés frente a programas/exámenes actuales del Eje 1 y Eje 2 y emite verdict: "APROBADO" o "BLOQUEADO" con diagnóstico en cumulativeDiagnosis.

Devuelve ÚNICAMENTE un bloque JSON válido (\`\`\`json ... \`\`\`):
{
  "content": "Evaluación o planteamiento de los 2 casos transversales en Markdown limpio",
  "verdict": "none" | "APROBADO" | "BLOQUEADO",
  "cumulativeDiagnosis": {
    "globalEliteMastery": "Áreas con dominio equivalente a la élite global",
    "operationalOnly": "Áreas en nivel solo operativo (teoría por reforzar)",
    "flightHoursPending": "Horas de vuelo / práctica externa pendiente"
  }
}`
        : `MODO: [AUTOPILOTO: EXAMEN CIEGO DE UNIDAD ${targetUnit.id}]
Actúas en Modo Examinador Independiente EN FRÍO (sin historial de estudio previo ni pistas).
Disciplina: ${curriculum.title}
Proyecto Real Transversal: ${curriculum.projectContext}
Unidad examinada: ${targetUnit.id} - ${targetUnit.title}
Entregable externo exigido: ${targetUnit.deliverable}
Bloques a evaluar (todos sin omisiones):
${unitBlocks.map((b) => `- ${b.id} (${b.title}): ${b.competencies}`).join('\n')}
Fuentes primarias de ${targetUnit.id}:
${[...unitSources.closedPdfs, ...unitSources.autoAi].map((s) => `- [${s.id}] ${s.authorYear} - ${s.title}`).join('\n')}

ENTREGABLE EXTERNO PRESENTADO POR EL USUARIO:
${deliverableText.trim() || '(El usuario aún no pegó su entregable externo — exígeselo antes de aprobar)'}

HISTORIAL EXCLUSIVO DE ESTE EXAMEN CIEGO:
${isolatedHistoryText || '(Inicio del examen en frío)'}

RESPUESTA / MENSAJE ACTUAL DEL EXAMINANDO:
"${userAnswer.trim()}"

Instrucciones del Examinador Ciego:
- Si el examinando recién inicia o pidió las preguntas del examen, audita primero el Entregable Externo (si lo pegó) y formula las 3 pruebas obligatorias concretas:
  1. Precisión Feynman (explicación exacta sin analogías ni muletillas).
  2. Transferencia inédita (caso nunca visto en su proyecto real).
  3. Detección de fallo sutil (código, fórmula o razonamiento con trampa oculta).
  En ese primer turno de preguntas, devuelve "verdict": "none".
- Cuando el examinando entregue sus respuestas + entregable, evalúa con rigor adversarial y devuelve "verdict": "APROBADO" (solo si aprueba los 4 criterios sin huecos) o "BLOQUEADO" (señalando la pieza rota exacta, re-enseñándola desde otro ángulo y lanzando una nueva prueba inédita).

Devuelve ÚNICAMENTE un bloque JSON válido (\`\`\`json ... \`\`\`):
{
  "content": "Texto claro, directo y riguroso del examinador en Markdown limpio",
  "verdict": "none" | "APROBADO" | "BLOQUEADO",
  "rubricChecks": {
    "deliverableAudit": "Estado o hallazgos de la auditoría adversarial del entregable",
    "feynmanPrecision": "Estado de la prueba de precisión Feynman (cero analogías)",
    "unseenTransfer": "Estado de la transferencia inédita",
    "subtleFlawDetection": "Estado de detección de fallo sutil"
  }
}`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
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

    const parsed = extractJsonObject<RawAiExamResponse>(response.text ?? '');
    const citations = extractCitations(response);

    const turn: ExamTurnStructured = {
      id: `exam_${Date.now().toString(36)}`,
      role: 'assistant',
      mode,
      unitId: targetUnit.id,
      content: parsed.content || 'Examen procesado.',
      verdict:
        parsed.verdict === 'APROBADO' || parsed.verdict === 'BLOQUEADO' ? parsed.verdict : 'none',
      rubricChecks: parsed.rubricChecks,
      cumulativeDiagnosis: parsed.cumulativeDiagnosis,
      citations,
      createdAtIso: new Date().toISOString(),
    };

    return NextResponse.json({ turn });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return NextResponse.json({ error: formatted.message }, { status: formatted.status });
  }
}
