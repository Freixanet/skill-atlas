export interface LocalChatGPTModel {
  slug: string;
  displayName: string;
}

export interface LocalChatGPTState {
  status: 'disconnected' | 'connecting' | 'connected' | 'reauth_required';
  sharing: boolean;
  account?: string;
  models: LocalChatGPTModel[];
  error?: string;
}

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';
