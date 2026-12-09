import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import type { ChatGPTEffort, LocalChatGPTModel, LocalChatGPTState } from './local-chatgpt-types';

type ChatGPTPart = { type: 'input_text'; text: string } |
  { type: 'input_file'; filename: string; file_data: string };

interface SdkSession {
  status: LocalChatGPTState['status'];
  sharing: boolean;
  profileId?: string;
  identity?: { name?: string; email?: string };
  error?: { code: string };
}

interface SdkClient {
  getSession(): Promise<SdkSession>;
  signIn(options?: { newProfile?: boolean; reconsent?: boolean }): Promise<SdkSession>;
  cancelSignIn(): void;
  disconnect(): Promise<void>;
  listModels(): Promise<LocalChatGPTModel[]>;
  streamResponse(options: {
    model: string;
    instructions: string;
    input: { role: 'user'; content: ChatGPTPart[] }[];
    webSearch: boolean;
    reasoningEffort?: ChatGPTEffort;
    signal?: AbortSignal;
  }): Promise<{ text: string; sources?: { url: string; title?: string }[] }>;
}

interface LocalRuntime {
  client: SdkClient;
  pending?: Promise<void>;
  error?: string;
  catalog?: { profileId: string; expires: number; models: Promise<LocalChatGPTModel[]> };
}

const execute = promisify(execFile);
const local = globalThis as typeof globalThis & { skillAtlasChatGPTRuntime?: Promise<LocalRuntime> };

export function isLocalChatGPTRequest(request: Request): boolean {
  const origin = process.env.SKILL_ATLAS_LOCAL_ORIGIN;
  if (!origin || !/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin)) return false;
  if (request.headers.get('host') !== new URL(origin).host) return false;
  const declaredOrigin = request.headers.get('origin');
  if (declaredOrigin) return declaredOrigin === origin;
  return request.method === 'GET' && request.headers.get('sec-fetch-site') === 'same-origin';
}

function keychainEncryption(helper: string) {
  let reading: Promise<Buffer> | undefined;
  function readKey() {
    reading ??= execute(helper, [], { encoding: 'buffer', timeout: 45_000, maxBuffer: 1024 })
      .then(({ stdout }) => {
        if (stdout.length !== 32) throw new Error('Invalid Keychain key');
        return stdout;
      })
      .catch(() => {
        reading = undefined;
        throw new Error('Keychain unavailable');
      });
    return reading;
  }

  return {
    id: 'skill-atlas-macos-keychain-aes256-gcm-v1',
    async isAvailable() {
      await access(helper, constants.X_OK);
      return true;
    },
    async encrypt(plaintext: string) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', await readKey(), nonce);
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
    },
    async decrypt(data: Uint8Array) {
      if (data.length < 28) throw new Error('Invalid encrypted credential');
      const bytes = Buffer.from(data);
      const decipher = createDecipheriv('aes-256-gcm', await readKey(), bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

async function createRuntime(): Promise<LocalRuntime> {
  const sdk = process.env.SKILL_ATLAS_CHATGPT_SDK;
  const storageDir = process.env.SKILL_ATLAS_CHATGPT_STORAGE;
  const keychain = process.env.SKILL_ATLAS_CHATGPT_KEYCHAIN;
  if (!sdk || !storageDir || !keychain) throw new Error('Local runtime not configured');

  const { createChatGPT } = await import(/* webpackIgnore: true */ pathToFileURL(sdk).href);
  const client: SdkClient = createChatGPT({
    appName: 'Skill Atlas',
    appId: 'skill-atlas',
    redirectPort: 0,
    sendHostId: true,
    storageDir,
    credentialEncryption: keychainEncryption(keychain),
    async openBrowser(url: string) {
      const target = new URL(url);
      if (target.origin !== 'https://auth.openai.com' || target.pathname !== '/api/accounts/authorize') {
        throw new Error('Unexpected authorization URL');
      }
      await execute('/usr/bin/open', [target.href], { timeout: 10_000 });
    },
  });
  return { client };
}

function runtime() {
  if (!process.env.SKILL_ATLAS_LOCAL_ORIGIN) throw new Error('Local ChatGPT is disabled');
  local.skillAtlasChatGPTRuntime ??= createRuntime().catch((error: unknown) => {
    local.skillAtlasChatGPTRuntime = undefined;
    throw error;
  });
  return local.skillAtlasChatGPTRuntime;
}

function getCatalog(instance: LocalRuntime, profileId: string) {
  if (instance.catalog?.profileId !== profileId || instance.catalog.expires <= Date.now()) {
    const models = instance.client.listModels().catch((error: unknown) => {
      if (instance.catalog?.models === models) instance.catalog = undefined;
      throw error;
    });
    instance.catalog = { profileId, models, expires: Date.now() + 5 * 60_000 };
  }
  return instance.catalog.models;
}

export function localChatGPTError(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : undefined;
  const status = typeof error === 'object' && error && 'status' in error ? error.status : undefined;
  switch (code) {
    case 'cancelled': return 'Se canceló la conexión. Puedes volver a intentarlo.';
    case 'access_denied':
    case 'sharing_not_enabled': return 'Autoriza el uso de tu plan en la pantalla de ChatGPT para crear mapas.';
    case 'sign_in_required':
    case 'reauth_required': return 'Vuelve a iniciar sesión con ChatGPT desde el avatar.';
    case 'credential_storage_unavailable':
    case 'credential_storage_invalid': return 'Desbloquea el Llavero de macOS y vuelve a intentarlo.';
    case 'model_not_available': return 'Elige un modelo disponible en tu cuenta de ChatGPT.';
    case 'reasoning_effort_not_available': return 'Elige un nivel de razonamiento disponible para este modelo.';
    case 'web_sources_missing': return 'ChatGPT no devolvió fuentes web. Prueba otro tema o elige otro modelo en el avatar.';
  }
  if (status === 429) return 'Alcanzaste un límite de ChatGPT. Revisa el uso de tu plan.';
  return 'No se pudo completar la conexión o la solicitud a ChatGPT. Inténtalo de nuevo.';
}

export async function getLocalChatGPTState(): Promise<LocalChatGPTState> {
  const instance = await runtime();
  if (instance.pending) return { status: 'connecting', sharing: false, models: [] };
  const session = await instance.client.getSession();
  const state: LocalChatGPTState = {
    status: session.status,
    sharing: session.sharing,
    account: session.identity?.email ?? session.identity?.name,
    models: [],
    error: instance.error ?? (session.error ? localChatGPTError(session.error) : undefined),
  };
  if (session.status === 'connected' && session.sharing && session.profileId) {
    try {
      state.models = await getCatalog(instance, session.profileId);
    } catch (error) {
      state.error = localChatGPTError(error);
    }
  }
  return state;
}

export async function changeLocalChatGPTSession(action: string) {
  const instance = await runtime();
  if (action === 'cancel') {
    instance.client.cancelSignIn();
    return;
  }
  if (instance.pending) return;
  instance.error = undefined;
  instance.catalog = undefined;
  if (action === 'disconnect') {
    await instance.client.disconnect();
    return;
  }
  instance.pending = instance.client.signIn({
    newProfile: action === 'switch',
    reconsent: action === 'reconnect',
  }).then(() => undefined, (error: unknown) => {
    instance.error = localChatGPTError(error);
  }).finally(() => {
    instance.pending = undefined;
  });
}

export async function generateWithLocalChatGPT(
  model: string,
  reasoningEffort: string | null,
  instructions: string,
  content: ChatGPTPart[],
  signal: AbortSignal,
) {
  const instance = await runtime();
  const session = await instance.client.getSession();
  if (session.status !== 'connected' || !session.sharing || !session.profileId) {
    throw Object.assign(new Error('ChatGPT plan not connected'), { code: 'sign_in_required' });
  }
  const models = await getCatalog(instance, session.profileId);
  const selectedModel = models.find(({ slug }) => slug === model);
  if (!selectedModel) {
    throw Object.assign(new Error('Unknown ChatGPT model'), { code: 'model_not_available' });
  }
  const effort = selectedModel.reasoningEfforts?.find((level) => level === reasoningEffort);
  if (reasoningEffort !== null && !effort) {
    throw Object.assign(new Error('Reasoning effort not available for model'), { code: 'reasoning_effort_not_available' });
  }
  return instance.client.streamResponse({
    model,
    instructions,
    input: [{ role: 'user', content }],
    webSearch: true,
    ...(effort ? { reasoningEffort: effort } : {}),
    signal,
  });
}
