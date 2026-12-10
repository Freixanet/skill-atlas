'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ChatGPTEffort, LocalChatGPTState } from '@/lib/local-chatgpt-types';

type Action = 'connect' | 'reconnect' | 'switch' | 'cancel' | 'disconnect';

export function useLocalChatGPT() {
  const [state, setState] = useState<LocalChatGPTState | null>(null);
  const [selectedModel, setSelectedModel] = useState('');
  const [effortsByModel, setEffortsByModel] = useState<Record<string, ChatGPTEffort | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/local-chatgpt', { cache: 'no-store' });
      if (response.ok) setState(await response.json());
    } catch {
      // The local service can be unavailable briefly while the app starts.
    }
  }, []);

  useEffect(() => {
    if (window.location.hostname !== '127.0.0.1') return;
    let alive = true;
    queueMicrotask(() => { if (alive) void refresh(); });
    window.addEventListener('focus', refresh);
    return () => {
      alive = false;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (state?.status !== 'connecting') return;
    const timer = window.setInterval(refresh, 1200);
    return () => window.clearInterval(timer);
  }, [refresh, state?.status]);

  async function changeSession(action: Action) {
    setBusy(true);
    setActionError(undefined);
    try {
      const response = await fetch('/api/local-chatgpt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setState(result);
      return true;
    } catch {
      setActionError('No se pudo completar la acción. Revisa la pestaña de ChatGPT e inténtalo de nuevo.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const models = state?.models ?? [];
  const chosenModel = state?.status === 'connected' && state.sharing
    ? models.find(({ slug }) => slug === selectedModel) ??
      models.find(({ slug }) => slug === 'gpt-6.2-sol') ?? models[0]
    : undefined;
  const model = chosenModel?.slug;
  const reasoningEfforts = chosenModel?.reasoningEfforts ?? [];
  const savedEffort = model ? effortsByModel[model] : undefined;
  const reasoningEffort = savedEffort && reasoningEfforts.includes(savedEffort) ? savedEffort : undefined;

  function setReasoningEffort(value: string) {
    if (!model) return;
    const effort = reasoningEfforts.find((option) => option === value);
    setEffortsByModel((previous) => ({ ...previous, [model]: effort }));
  }

  return { state, model, setSelectedModel, reasoningEfforts, reasoningEffort, setReasoningEffort, busy, actionError, changeSession };
}

export type LocalChatGPTControl = ReturnType<typeof useLocalChatGPT>;
