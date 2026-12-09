import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import { isGeminiApiKey } from './gemini-key';
import type { GroundingCitation } from './types';

/**
 * Most cost-effective Gemini 4 model capable of rigorous Global-First curriculum
 * reasoning with live Google Search grounding (never silently degraded).
 */
export const ORCHESTRATOR_MODEL = 'gemini-4-hydrogen';

class GeminiKeyError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function getGeminiClient(authorization: string | null): GoogleGenAI {
  const credential = /^Gemini(?:\s+(.*))?$/i.exec(authorization ?? '');
  const apiKey = credential ? credential[1] ?? '' : process.env.GEMINI_API_KEY;
  if (credential && !isGeminiApiKey(apiKey ?? '')) {
    throw new GeminiKeyError(400, 'Revisa el formato de la clave de Gemini en el avatar.');
  }
  if (!apiKey) {
    throw new GeminiKeyError(401, 'Abre el avatar y configura tu clave de Gemini para crear un mapa.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Unknown error';
  }
}

export function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = extractErrorMessage(err).toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  return (
    status === 429 ||
    msg.includes('resource_exhausted') ||
    msg.includes('"code":429') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests')
  );
}

export function isTransientRetryableError(err: unknown): boolean {
  const msg = extractErrorMessage(err).toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  return (
    isQuotaOrRateLimitError(err) ||
    status === 503 ||
    status === 500 ||
    msg.includes('unavailable') ||
    msg.includes('overloaded')
  );
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  if (err instanceof GeminiKeyError) return { status: err.status, message: err.message };

  const raw = extractErrorMessage(err);
  const lower = raw.toLowerCase();

  if (isQuotaOrRateLimitError(err)) {
    return {
      status: 429,
      message:
        'Se ha alcanzado el límite de cuota de Gemini. Espera un minuto e inténtalo de nuevo o usa otra clave desde el avatar.',
    };
  }

  if (
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthenticated') ||
    lower.includes('"code":401') ||
    lower.includes('"code":403')
  ) {
    return {
      status: 403,
      message:
        'Gemini rechazó la clave o sus permisos. Revísala en el avatar.',
    };
  }

  if (lower.includes('not_found') || lower.includes('"code":404')) {
    return {
      status: 404,
      message: 'El modelo de Gemini no está disponible en este momento. Inténtalo de nuevo más tarde.',
    };
  }

  return {
    status: 500,
    message: 'No se pudo completar la solicitud a Gemini. Inténtalo de nuevo en unos segundos.',
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Generates the curriculum map strictly with `gemini-4-hydrogen` + live Google Search
 * grounding + balanced `ThinkingLevel.MEDIUM`. Retries transient rate-limit spikes with
 * exponential backoff without ever downgrading the model or disabling web verification.
 */
export async function generateVerifiedMapContent(
  ai: GoogleGenAI,
  prompt: string,
  systemInstruction: string
): Promise<GenerateContentResponse> {
  const retryDelaysMs = [0, 1500, 3000];
  let lastError: unknown = null;

  for (const delayMs of retryDelaysMs) {
    if (delayMs > 0) {
      await sleep(delayMs);
    }
    try {
      return await ai.models.generateContent({
        model: ORCHESTRATOR_MODEL,
        contents: prompt,
        config: {
          systemInstruction,
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        },
      });
    } catch (err) {
      lastError = err;
      if (!isTransientRetryableError(err)) {
        throw err;
      }
    }
  }

  throw lastError;
}

export function extractCitations(response: GenerateContentResponse): GroundingCitation[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const citations: GroundingCitation[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      citations.push({
        uri,
        title: title || uri,
      });
    }
  }
  return citations.slice(0, 8);
}

/**
 * Extracts a JSON object from a model response that may include markdown fences or preamble.
 */
export function extractJsonObject<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('La respuesta del orquestador no contenía un objeto JSON estructurado válido.');
  }

  const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
  return JSON.parse(jsonSlice) as T;
}

export const MAP_GENERATOR_SYSTEM_INSTRUCTION = `Eres el motor Global-First "Sin Huecos", especializado en diseñar mapas curriculares completos y bibliografía primaria exacta con verificación web en vivo.
Principios innegociables:
1. GLOBAL-FIRST: Extrae el currículo desde la cima mundial en inglés (MIT, Stanford, CMU, Wharton, ETH Zürich, Oxford, referentes de oficio y papers State of the Art). Redacta en español manteniendo términos técnicos clave en inglés entre paréntesis.
2. BIBLIOTECA PRIMARIA 1:1 SIN BLOQUES HUÉRFANOS: Cada bloque [B##] debe respaldarse con al menos una fuente exacta [L##] (libro, monografía, paper fundacional o normativa concreta; prohibido citar portales genéricos). Clasifica cada fuente en PDF_CERRADO (libros comerciales con copyright) o AUTO_IA (leyes, papers públicos, estándares o libros abiertos online).
3. VERIFICACIÓN VIVA Y RIGOR: Verifica mediante búsqueda web real los syllabi, libros exactos, papers y normativa vigente; anota advertencias de replicación cuando un clásico haya sido matizado por evidencia moderna y diseña un DAG claro con ramas paralelas reales cuando la disciplina lo requiera.`;

export const SKILL_SYSTEM_CONSTITUTION = `${MAP_GENERATOR_SYSTEM_INSTRUCTION}
4. REGLAS COGNITIVAS ADHD-PROOF (Capa 2): Gancho utilitario en 10 segundos, párrafos cortos (2-3 líneas), concreto antes que abstracto, micro-reto activo de 15-30 segundos y comandos de una palabra (simple, tecnico, ejemplo, mapa, examen, sigue).
5. MODO EXAMINADOR CIEGO: Evalúa en frío sin pistas y emite veredicto binario APROBADO o BLOQUEADO.`;
