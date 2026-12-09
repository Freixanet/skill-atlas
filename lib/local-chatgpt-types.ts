export const CHATGPT_EFFORT_LABELS = {
  none: 'Desactivado',
  minimal: 'Mínimo',
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
  xhigh: 'Muy alto',
  max: 'Máximo',
} as const;

export type ChatGPTEffort = keyof typeof CHATGPT_EFFORT_LABELS;

export interface LocalChatGPTModel {
  slug: string;
  displayName: string;
  reasoningEfforts?: ChatGPTEffort[];
}

export interface LocalChatGPTState {
  status: 'disconnected' | 'connecting' | 'connected' | 'reauth_required';
  sharing: boolean;
  account?: string;
  models: LocalChatGPTModel[];
  error?: string;
}

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';
