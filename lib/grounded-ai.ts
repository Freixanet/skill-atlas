import { AI_PROVIDERS, isAiApiKey, isAiProvider, type AiCredential, type AiProvider } from './ai-providers';
import { extractCitations, formatGeminiError, generateVerifiedMapContent, getGeminiClient, ORCHESTRATOR_MODEL } from './gemini';
import { generateWithLocalChatGPT, isLocalChatGPTRequest, localChatGPTError } from './local-chatgpt';
import { evidenceKey, LearningError } from './learning-contract';
import type { GroundingCitation } from './types';

type PdfPart = { inlineData: { mimeType: string; data: string } };
export type GroundedPart = { text: string } | PdfPart;

interface GroundedResult {
  text: string;
  citations: GroundingCitation[];
}

interface WebSource {
  url?: string;
  title?: string;
}

interface OpenAiResponse {
  status: string;
  output: {
    type: string;
    content?: { type: string; text?: string; annotations?: (WebSource & { type: string })[] }[];
    action?: { sources?: WebSource[] };
  }[];
}

interface ClaudeBlock {
  type: string;
  text?: string;
  citations?: (WebSource & { type: string })[] | null;
  content?: (WebSource & { type: string })[] | { type: string; error_code?: string };
}

interface ClaudeResponse {
  stop_reason: string;
  content: ClaudeBlock[];
}

class AiRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function readCredential(authorization: string | null): AiCredential {
  const [scheme, key, ...extra] = authorization?.trim().split(/\s+/) ?? [];
  const provider = scheme?.toLowerCase();
  if (!provider || provider === 'bearer') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) return { provider: 'gemini', apiKey };
    throw new AiRequestError(401, 'Abre el avatar y configura una clave de API para crear un mapa.');
  }

  if (!isAiProvider(provider)) {
    throw new AiRequestError(400, 'Elige un proveedor de IA compatible en el avatar.');
  }
  if (!key || extra.length || !isAiApiKey(key)) {
    throw new AiRequestError(400, `Revisa el formato de la clave de ${AI_PROVIDERS[provider].name} en el avatar.`);
  }
  return { provider, apiKey: key };
}

function webCitations(sources: WebSource[]): GroundingCitation[] {
  const citations = new Map<string, GroundingCitation>();
  for (const { url, title } of sources) {
    if (!url || citations.has(url) || !URL.canParse(url)) continue;
    const { protocol } = new URL(url);
    if (protocol !== 'https:' && protocol !== 'http:') continue;
    citations.set(url, { uri: url, title: title || url });
  }
  return [...citations.values()];
}

function requirePdf(part: PdfPart): string {
  if (part.inlineData.mimeType !== 'application/pdf') {
    throw new AiRequestError(400, 'Adjunta las fuentes en formato PDF.');
  }
  return part.inlineData.data;
}

function openAiParts(parts: GroundedPart[]) {
  return parts.map((part, index) => 'text' in part
    ? { type: 'input_text' as const, text: part.text }
    : { type: 'input_file' as const, filename: `fuente-${index + 1}.pdf`, file_data: `data:application/pdf;base64,${requirePdf(part)}` });
}

async function postJson<T>(
  provider: AiProvider,
  url: string,
  headers: Record<string, string>,
  body: object,
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    redirect: 'error',
    cache: 'no-store',
  });
  if (response.ok) return response.json();

  const name = AI_PROVIDERS[provider].name;
  if (response.status === 401 || response.status === 403) {
    throw new AiRequestError(403, `${name} rechazó la clave o sus permisos. Revísala en el avatar.`);
  }
  if (response.status === 429) {
    throw new AiRequestError(429, `${name} alcanzó su límite de cuota. Revisa el uso en la consola del proveedor.`);
  }
  if (response.status === 404) {
    throw new AiRequestError(404, `El modelo seleccionado no está disponible para esta clave de ${name}.`);
  }
  if (response.status === 400) {
    const data = await response.json().catch(() => null);
    const message = typeof data?.error?.message === 'string' ? data.error.message : '';
    if (/web.search/i.test(message)) {
      throw new AiRequestError(400, `Revisa que la búsqueda web esté habilitada para esta clave de ${name}.`);
    }
  }
  throw new AiRequestError(502, `${name} no pudo completar la solicitud. Inténtalo de nuevo.`);
}

function verifiedResult(provider: AiProvider, text: string, sources: WebSource[]): GroundedResult {
  const citations = webCitations(sources);
  if (!text.trim() || citations.length === 0) {
    throw new AiRequestError(502, `${AI_PROVIDERS[provider].name} no devolvió una respuesta con fuentes web. Inténtalo de nuevo.`);
  }
  return { text, citations };
}

async function identifyGeminiSources(citations: GroundingCitation[]) {
  return Promise.all(citations.map(async citation => {
    const url = new URL(citation.uri);
    if (url.origin !== 'https://vertexaisearch.cloud.google.com' || !url.pathname.startsWith('/grounding-api-redirect/')) return citation;
    try {
      // Retain Google's attribution link. Resolve only its first hop and never fetch the destination.
      const location = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(2500) });
      const target = location.headers.get('location');
      const canonicalUri = target && evidenceKey(target);
      return location.status >= 300 && location.status < 400 && canonicalUri ? { ...citation, canonicalUri } : citation;
    } catch {
      return citation;
    }
  }));
}

async function generateWithOpenAi(apiKey: string, parts: GroundedPart[], instructions: string): Promise<GroundedResult> {
  const content = openAiParts(parts);
  const response = await postJson<OpenAiResponse>('openai', 'https://api.openai.com/v1/responses', {
    Authorization: `Bearer ${apiKey}`,
  }, {
    model: 'gpt-6.2-sol',
    instructions,
    input: [{ role: 'user', content }],
    tools: [{ type: 'web_search' }],
    tool_choice: 'required',
    include: ['web_search_call.action.sources'],
    max_tool_calls: 8,
    max_output_tokens: 16_384,
    reasoning: { effort: 'medium' },
    store: false,
  });

  if (response.status !== 'completed') {
    throw new AiRequestError(502, 'OpenAI dejó la respuesta incompleta. Inténtalo de nuevo.');
  }
  const texts = response.output
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content ?? [])
    .filter((item) => item.type === 'output_text');
  const cited = texts.flatMap((item) => (item.annotations ?? []).filter((entry) => entry.type === 'url_citation'));
  const searched = response.output.flatMap((item) => item.action?.sources ?? []);
  return verifiedResult('openai', texts.map((item) => item.text ?? '').join(''), [...cited, ...searched]);
}

async function generateWithClaude(apiKey: string, parts: GroundedPart[], system: string): Promise<GroundedResult> {
  const content = parts.map((part) => 'text' in part
    ? { type: 'text', text: part.text }
    : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: requirePdf(part) } });
  const messages: { role: string; content: ClaudeBlock[] }[] = [{ role: 'user', content }];
  const headers = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  const body = {
    model: 'claude-sonnet-5-5',
    max_tokens: 16_384,
    system,
    messages,
    tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }],
  };

  // Claude can pause a turn while its web-search tool is running.
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await postJson<ClaudeResponse>('anthropic', 'https://api.anthropic.com/v1/messages', headers, body);
    if (response.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: response.content });
      continue;
    }
    if (response.stop_reason !== 'end_turn') break;

    const blocks = [...messages.slice(1).flatMap((message) => message.content), ...response.content];
    const texts = blocks.filter((block) => block.type === 'text');
    const cited = texts.flatMap((block) => (block.citations ?? []).filter((entry) => entry.type === 'web_search_result_location'));
    const searched = blocks
      .filter((block) => block.type === 'web_search_tool_result')
      .flatMap((block) => Array.isArray(block.content) ? block.content : []);
    return verifiedResult('anthropic', texts.map((block) => block.text ?? '').join(''), [...cited, ...searched]);
  }

  throw new AiRequestError(502, 'Claude dejó la respuesta incompleta. Inténtalo de nuevo.');
}

export async function generateGroundedContent(
  authorization: string | null,
  input: string | GroundedPart[],
  instructions: string,
): Promise<GroundedResult> {
  const { provider, apiKey } = readCredential(authorization);
  const parts = typeof input === 'string' ? [{ text: input }] : input;

  if (provider === 'openai') return generateWithOpenAi(apiKey, parts, instructions);
  if (provider === 'anthropic') return generateWithClaude(apiKey, parts, instructions);

  try {
    const ai = getGeminiClient(apiKey);
    const response = typeof input === 'string'
      ? await generateVerifiedMapContent(ai, input, instructions)
      : await ai.models.generateContent({
        model: ORCHESTRATOR_MODEL,
        contents: { parts: input },
        config: { systemInstruction: instructions, tools: [{ googleSearch: {} }] },
      });
    const grounded = verifiedResult('gemini', response.text ?? '', extractCitations(response).map(({ uri, title }) => ({ url: uri, title })));
    return { ...grounded, citations: await identifyGeminiSources(grounded.citations) };
  } catch (error) {
    if (error instanceof AiRequestError) throw error;
    const { status, message } = formatGeminiError(error);
    throw new AiRequestError(status, message);
  }
}

export async function generateForRequest(
  request: Request,
  input: string | GroundedPart[],
  instructions: string,
): Promise<GroundedResult> {
  const model = request.headers.get('x-skill-atlas-chatgpt');
  if (!model) return generateGroundedContent(request.headers.get('authorization'), input, instructions);
  if (!isLocalChatGPTRequest(request)) throw new AiRequestError(403, 'Conecta ChatGPT desde la versión local de Skill Atlas.');

  const parts = typeof input === 'string' ? [{ text: input }] : input;
  const content = openAiParts(parts);
  let result;
  try {
    result = await generateWithLocalChatGPT(
      model,
      request.headers.get('x-skill-atlas-chatgpt-effort'),
      instructions,
      content,
      request.signal,
    );
  } catch (error) {
    throw new AiRequestError(502, localChatGPTError(error));
  }
  return verifiedResult('openai', result.text, result.sources ?? []);
}

export function formatAiError(error: unknown): { status: number; message: string } {
  if (error instanceof AiRequestError || error instanceof LearningError) return { status: error.status, message: error.message };
  return { status: 500, message: 'No se pudo completar la solicitud. Inténtalo de nuevo en unos segundos.' };
}
