export const GEMINI_API_KEY_MAX_LENGTH = 512;

export function isGeminiApiKey(value: string): boolean {
  return value.length <= GEMINI_API_KEY_MAX_LENGTH && /^[A-Za-z0-9._~+/-]+=*$/.test(value);
}
