import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { extractJsonObject, MAP_GENERATOR_SYSTEM_INSTRUCTION } from '@/lib/gemini';
import { formatAiError, generateForRequest } from '@/lib/grounded-ai';
import { auditZeroOrphans, detectInputLane, getUnitSources } from '@/lib/curriculum-engine';
import { LearningError, atomicBlockSchema, dimensionSchema, findingSchema, hasEvidence, hasSourceEvidence, nonempty, primarySourceSchema, unitSchema, validateGraph } from '@/lib/learning-contract';
import type { Curriculum, GroundingCitation } from '@/lib/types';

export const maxDuration = 120;

const inputSchema = z.object({
  topic: nonempty.max(4000), explicitLane: z.enum(['A', 'B', 'C']).optional(), projectContext: nonempty.max(2000).optional(),
});
const findingsSchema = z.object({ findings: z.array(findingSchema) });
const mapSchema = z.object({
  title: nonempty, level: z.enum(['Fundamentos', 'Intermedio', 'Avanzado']).default('Fundamentos'),
  estimatedDuration: nonempty.optional(), academicAxis: nonempty.optional(), eliteAxis: nonempty.optional(), frontierAxis: nonempty.optional(),
  projectContext: nonempty.optional(), epistemicBoundaryNote: nonempty,
  units: z.array(unitSchema.omit({ status: true, zoomCompleted: true })).min(1),
  sources: z.array(primarySourceSchema.omit({ coverUrl: true })).min(1),
  blocks: z.array(atomicBlockSchema.omit({ completedPlanes: true, isZoomInjected: true }).extend({ sourceAnchors: z.array(z.object({ sourceId: nonempty, section: nonempty })).min(1) })).min(1),
  findings: z.array(findingSchema).optional(), dimensions: z.array(dimensionSchema).optional(),
});
const axes = ['academico', 'profesional', 'frontera'];
const blindSpots = ['destreza', 'contra-canon', 'investigacion', 'comercializacion'];

function checkFindings(findings: z.infer<typeof findingSchema>[], expected: string[], citations: GroundingCitation[]) {
  if (findings.some(item => !hasEvidence(item.evidenceUrl, citations)) || expected.some(area => !findings.some(item => item.area === area))) {
    throw new LearningError('La investigación dejó áreas sin una cita de búsqueda identificable. Vuelve a generar el mapa.', 502);
  }
  return { findings, citations };
}

export async function POST(req: NextRequest) {
  try {
    const request = inputSchema.safeParse(await req.json());
    if (!request.success) throw new LearningError('Escribe un tema válido para crear el mapa.');
    const { topic, explicitLane, projectContext } = request.data;
    const detected = detectInputLane(topic, explicitLane);
    if (detected.mode !== 'new') throw new LearningError('Usa «Importar Archivo Maestro» para ejecutar un traspaso.');
    const { lane } = detected;
    const topicContext = `Petición del estudiante: ${JSON.stringify(topic)}. Proyecto indicado: ${JSON.stringify(projectContext ?? '')}.`;

    const waves: NonNullable<Curriculum['research']>['waves'] = [];
    if (lane === 'C') {
      const first = await generateForRequest(req, `${topicContext}
OLEADA 1. Mapea en inglés las escuelas y ramas relevantes. Busca por separado: academico (syllabi de líderes mundiales, código de curso o una ausencia explícita), profesional (institutos, oficio y certificaciones de referencia) y frontera (papers, estándares y documentación técnica actual). Usa el idioma de la consulta para explicar los hallazgos. No inventes códigos ni uses un ranking genérico como prueba.
Devuelve JSON {"findings":[{"area":"academico|profesional|frontera","finding":"Hallazgo concreto con institución, obra o código preciso","evidenceUrl":"URL exacta respaldada por una cita de la búsqueda"}]} con las tres áreas.`, MAP_GENERATOR_SYSTEM_INSTRUCTION);
      const result = findingsSchema.parse(extractJsonObject(first.text));
      waves.push(checkFindings(result.findings, axes, first.citations));
    }

    const laneInstruction = lane === 'A'
      ? 'Carril A. Un microtema de 2–5 minutos. Usa una unidad con un solo bloque para resolverlo en uno o dos turnos.'
      : lane === 'B'
        ? 'Carril B. Tema medio de 15–30 minutos. Crea un mapa de 3 a 5 bloques.'
        : `Carril C. OLEADA 2. Usa la oleada 1 como punto de partida: ${JSON.stringify(waves[0])}.
Antes de redactar el mapa busca explícitamente en inglés estos cuatro puntos ciegos: destreza (destrezas de base), contra-canon (revisiones y replicaciones), investigacion (captura de evidencia sin sesgo) y comercializacion (presupuesto, precio y operación del oficio). Registra al menos un hallazgo con cita de búsqueda de esta oleada para cada área. Integra todas las ramas pertinentes y deja tantos bloques y fuentes como se necesiten. Un inventario de disciplinas amplias suele tener 30–48 bloques, sin un tope de biblioteca.
Audita siete dimensiones: 1 fundamentos e historia global con casos; 2 ciencias, lenguajes y estadística adyacentes; 3 industria y estrategia; 4 investigación y validación experimental; 5 ejecución física/presencial y digital; 6 economía unitaria, pricing y negocio; 7 regulación EE. UU./global y UE/local, con códigos vigentes y defensa oral/portafolio. Para cada dimensión lista bloques asociados o explica por qué no aplica. Los prerrequisitos son dependencias reales: coloca primero los fundamentos y permite ramas paralelas donde sea posible.`;

    const result = await generateForRequest(req, `${topicContext}
${laneInstruction}
Empieza desde cero si no se indican conocimientos previos. Usa títulos claros en español y explica la terminología técnica inglesa al introducirla. En U1 empieza por una tarea concreta. Para Texas Hold’em desde cero, «Cómo se juega una mano» y «Qué puedes hacer en tu turno» son ejemplos de claridad. Ordena el mapa desde la base hasta lo avanzado. Los primeros conceptos no presuponen vocabulario que aún no se ha enseñado.
Cada fuente debe ser una obra exacta, un paper, un curso o un artículo legal específico. url identifica la obra y evidenceUrl debe corresponder a una cita real de la búsqueda en esta petición o en la oleada previa. Si el proveedor enlaza a través de un redireccionamiento de búsqueda, evidenceUrl conserva esa cita y url contiene la página exacta de la obra. Anota revisiones empíricas cuando apliquen. En cada bloque incluye la sección o el capítulo de cada fuente usada. Ofrece hasta cuatro PDFs cerrados de cada unidad cuando sean necesarios y distribuye los demás entre las unidades a las que correspondan. No uses portales genéricos, referencias de relleno ni IDs de otro bloque.
Devuelve únicamente JSON válido con esta estructura. Omite campos opcionales vacíos. Los identificadores y referencias de ejemplo se sustituyen por los reales:
{"title":"Tema", "level":"Fundamentos", "estimatedDuration":"12 semanas", "academicAxis":"Evidencia académica", "eliteAxis":"Evidencia profesional", "frontierAxis":"Frontera y contra-canon", "projectContext":"Caso práctico realizable", "epistemicBoundaryNote":"Límite entre evidencia replicada y tradición profesional",
"sources":[{"id":"L01","kind":"AUTO_IA","authorYear":"Autor (Año)","title":"Título exacto","url":"URL exacta de la obra","evidenceUrl":"Cita de búsqueda","scopeNote":"Qué secciones respaldan qué bloques","unitIds":["U1"]}],
"blocks":[{"id":"B01","title":"Una acción concreta","competencies":"Qué podrá demostrar","axis":"Académico","unitId":"U1","sourceIds":["L01"],"sourceAnchors":[{"sourceId":"L01","section":"Capítulo, artículo o sección exactos"}]}],
"units":[{"id":"U1","title":"Qué aprenderás primero","summary":"Qué podrás hacer","shortSummary":"Detalle breve del paso","blockIds":["B01"],"prerequisites":[],"deliverable":"Producto verificable en el proyecto"}],
"findings":[{"area":"destreza","finding":"Hallazgo de oleada 2","evidenceUrl":"Cita de esta oleada"}],
"dimensions":[{"dimension":1,"blockIds":["B01"]}]}
Los campos findings y dimensions son obligatorios en Carril C y se omiten en A/B. Una dimensión que no aplica usa blockIds vacío y reason concreto. Los estados de progreso los asigna la aplicación.`, MAP_GENERATOR_SYSTEM_INSTRUCTION);
    const parsed = mapSchema.parse(extractJsonObject(result.text));
    const citations = [...new Map([...waves.flatMap(wave => wave.citations), ...result.citations].map(citation => [citation.uri, citation])).values()];
    const units: Curriculum['units'] = parsed.units.map((unit, index) => ({ ...unit, status: index === 0 ? 'en_curso' : 'pendiente' }));
    const blocks: Curriculum['blocks'] = parsed.blocks.map(block => ({ ...block, completedPlanes: [] }));
    const sources = parsed.sources;
    validateGraph({ units, blocks, sources });
    if (units[0].prerequisites.length) throw new LearningError('La primera unidad debe poder iniciarse sin prerrequisitos.', 502);
    if ((lane === 'A' && (units.length !== 1 || blocks.length !== 1)) || (lane === 'B' && (blocks.length < 3 || blocks.length > 5))) {
      throw new LearningError('El proveedor devolvió un alcance diferente al del tema solicitado.', 502);
    }
    if (sources.some(source => !hasSourceEvidence(source, citations))) {
      throw new LearningError('El mapa contiene una fuente sin una obra concreta o sin evidencia de la búsqueda.', 502);
    }
    if (blocks.some(block => block.sourceIds.some(id => !block.sourceAnchors?.some(anchor => anchor.sourceId === id)))) {
      throw new LearningError('Hay bloques sin una sección verificable de su fuente primaria.', 502);
    }
    const referenced = new Set(blocks.flatMap(block => block.sourceIds));
    if (sources.some(source => !referenced.has(source.id))) throw new LearningError('Hay fuentes que no respaldan ningún bloque del mapa.', 502);
    if (units.some(unit => getUnitSources(unit.id, sources, blocks).closedPdfs.length > 4)) {
      throw new LearningError('Distribuye los PDFs cerrados entre las unidades a las que correspondan.', 502);
    }
    let research: Curriculum['research'];
    if (lane === 'C') {
      if (![parsed.academicAxis, parsed.eliteAxis, parsed.frontierAxis].every(Boolean)) throw new LearningError('Faltan los tres ejes documentados.', 502);
      if (!projectContext && !parsed.projectContext) throw new LearningError('Falta el proyecto que conecta las actividades del mapa.', 502);
      waves.push(checkFindings(parsed.findings ?? [], blindSpots, result.citations));
      const dimensions = parsed.dimensions ?? [];
      if (dimensions.length !== 7 || new Set(dimensions.map(entry => entry.dimension)).size !== 7 || dimensions.some(entry =>
        (!entry.blockIds.length && !entry.reason) || entry.blockIds.some(id => !blocks.some(block => block.id === id)))) {
        throw new LearningError('Falta la auditoría de las siete dimensiones del mapa.', 502);
      }
      research = { waves, dimensions };
    }
    const now = new Date().toISOString();
    const curriculum: Curriculum = {
      id: `curr_${crypto.randomUUID()}`, ownerId: 'local-user', title: parsed.title, lane, level: parsed.level,
      estimatedDuration: lane === 'A' ? '2–5 minutos' : lane === 'B' ? '15–30 minutos' : parsed.estimatedDuration ?? `${Math.max(6, units.length * 2)} semanas`,
      academicAxis: parsed.academicAxis ?? '', eliteAxis: parsed.eliteAxis ?? '', frontierAxis: parsed.frontierAxis ?? '',
      projectContext: projectContext ?? parsed.projectContext ?? '', epistemicBoundaryNote: parsed.epistemicBoundaryNote,
      activeUnitId: units[0].id, activeBlockId: units[0].blockIds[0], activePlane: 1, turnCount: 0, cumulativeAuditsCompleted: 0,
      units, blocks, sources, debts: [], loadedPdfIds: [], verificationCitations: citations, research,
      createdAtIso: now, updatedAtIso: now,
    };
    return NextResponse.json({ curriculum, citations, orphanCheck: auditZeroOrphans(blocks, sources) });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'El modelo devolvió un mapa o una investigación incompletos. Inténtalo de nuevo.' }, { status: 502 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'La solicitud o la respuesta del modelo no tenía un formato válido.' }, { status: 400 });
    const formatted = formatAiError(error);
    return NextResponse.json({ error: formatted.message }, { status: formatted.status });
  }
}
