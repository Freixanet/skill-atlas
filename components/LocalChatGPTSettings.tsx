'use client';

import { useId, useState } from 'react';
import { CHATGPT_EFFORT_LABELS, CHATGPT_USAGE_URL } from '@/lib/local-chatgpt-types';
import type { LocalChatGPTControl } from '@/hooks/use-local-chatgpt';

interface Props {
  chatgpt: LocalChatGPTControl;
}

export function LocalChatGPTSettings({ chatgpt }: Props) {
  const id = useId();
  const [showWelcome, setShowWelcome] = useState(() => {
    try { return window.localStorage.getItem('skill-atlas-chatgpt-plan-seen') !== '1'; }
    catch { return false; }
  });
  const { state, model, busy, actionError, setSelectedModel, reasoningEfforts, reasoningEffort, setReasoningEffort, changeSession } = chatgpt;
  if (!state) return null;

  const connected = state.status === 'connected' && state.sharing;
  const connecting = state.status === 'connecting';
  const error = actionError || state.error;
  return (
    <section aria-labelledby={id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 id={id} className="text-sm font-semibold text-slate-900">Cuenta de ChatGPT</h3>
      {connected ? (
        <div className="mt-2 space-y-3">
          <p className="break-all text-sm text-slate-700">{state.account ?? 'Cuenta conectada'}</p>
          {showWelcome && (
            <div className="rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-sm text-slate-800">
              <p>Tus solicitudes elegibles usan tu plan de ChatGPT.</p>
              <button
                type="button"
                onClick={() => {
                  try { localStorage.setItem('skill-atlas-chatgpt-plan-seen', '1'); } catch { /* Optional display preference. */ }
                  setShowWelcome(false);
                }}
                className="mt-2 font-semibold text-indigo-700"
              >
                Entendido
              </button>
            </div>
          )}
          {model && (
            <div className="text-sm font-medium">
              <label htmlFor={`${id}-model`} className="block">Modelo</label>
              <select
                id={`${id}-model`}
                value={model}
                onChange={(event) => setSelectedModel(event.currentTarget.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              >
                {state.models.map(({ slug, displayName }) => <option value={slug} key={slug}>{displayName}</option>)}
              </select>
            </div>
          )}
          {reasoningEfforts.length > 0 && (
            <div className="text-sm font-medium">
              <label htmlFor={`${id}-reasoning`} className="block">Nivel de razonamiento</label>
              <select
                id={`${id}-reasoning`}
                value={reasoningEffort ?? ''}
                onChange={(event) => setReasoningEffort(event.currentTarget.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Predeterminado del modelo</option>
                {reasoningEfforts.map((effort) => <option value={effort} key={effort}>{CHATGPT_EFFORT_LABELS[effort]}</option>)}
              </select>
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <a href={CHATGPT_USAGE_URL} target="_blank" rel="noreferrer" className="text-indigo-700 underline">Gestionar uso</a>
            <button type="button" disabled={busy} onClick={() => void changeSession('switch')} className="text-slate-700 underline">Cambiar cuenta</button>
            <button type="button" disabled={busy} onClick={() => void changeSession('disconnect')} className="text-slate-700 underline">Desconectar</button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 text-sm leading-5 text-slate-600">Crea mapas con un plan de ChatGPT elegible.</p>
          {connecting ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <span role="status">Continúa en tu navegador.</span>
              <button type="button" onClick={() => void changeSession('cancel')} className="text-indigo-700 underline">Cancelar conexión</button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void changeSession(state.status === 'connected' ? 'reconnect' : 'connect')}
              className="mt-3 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
            >
              Continuar con ChatGPT
            </button>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
