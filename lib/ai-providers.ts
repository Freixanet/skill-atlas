export const AI_PROVIDERS = {
  gemini: { name: 'Google Gemini', scheme: 'Gemini', keysUrl: 'https://aistudio.google.com/app/apikey' },
  openai: { name: 'OpenAI', scheme: 'OpenAI', keysUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic Claude', scheme: 'Anthropic', keysUrl: 'https://platform.claude.com/keys/api-keys' },
} as const;

export type AiProvider = keyof typeof AI_PROVIDERS;

export interface AiCredential {
  provider: AiProvider;
  apiKey: string;
}

export const AI_API_KEY_MAX_LENGTH = 512;

export function isAiProvider(value: string): value is AiProvider {
  return Object.hasOwn(AI_PROVIDERS, value);
}

export function isAiApiKey(value: string): boolean {
  return value.length <= AI_API_KEY_MAX_LENGTH && /^[A-Za-z0-9._~+/-]+=*$/.test(value);
}
