'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { UserRound } from 'lucide-react';
import { LocalChatGPTSettings } from './LocalChatGPTSettings';
import type { LocalChatGPTControl } from '@/hooks/use-local-chatgpt';
import { AI_API_KEY_MAX_LENGTH, AI_PROVIDERS, isAiApiKey, isAiProvider, type AiCredential, type AiProvider } from '@/lib/ai-providers';

interface AiSettingsProps {
  activeProvider: AiProvider | null;
  onChange: (credential: AiCredential | null) => void;
  chatgpt: LocalChatGPTControl;
}

export function AiSettings({ activeProvider, onChange, chatgpt }: AiSettingsProps) {
  const id = useId();
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [keyMode, setKeyMode] = useState(false);
  const showPlan = Boolean(chatgpt.state) && !keyMode;
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  function closeSettings() {
    dialog.current?.close();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = input.current;
    if (!field) return;

    const apiKey = field.value.trim();
    if (!isAiApiKey(apiKey)) {
      field.setCustomValidity('Pega una clave de API válida, sin espacios.');
      field.reportValidity();
      return;
    }

    onChange({ provider, apiKey });
    closeSettings();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label="Configurar proveedor de IA"
        aria-haspopup="dialog"
        title="Configurar proveedor de IA"
        onClick={() => {
          setProvider(activeProvider ?? 'gemini');
          setKeyMode(activeProvider !== null);
          dialog.current?.showModal();
        }}
        className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <UserRound aria-hidden="true" className="size-5" />
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={showPlan ? undefined : `${id}-help`}
        onClose={() => {
          if (input.current) {
            input.current.value = '';
            input.current.setCustomValidity('');
          }
          trigger.current?.focus();
        }}
        className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/35 sm:p-6"
      >
        <h2 id={`${id}-title`} className="text-lg font-semibold">Proveedor de IA</h2>
        {chatgpt.state && (
          <div
            role="group"
            aria-label="Forma de acceso"
            className="my-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
          >
            <button
              type="button"
              aria-pressed={showPlan}
              onClick={() => setKeyMode(false)}
              className="cursor-pointer rounded-lg px-2 py-2 text-sm font-medium text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm"
            >
              Plan de ChatGPT
            </button>
            <button
              type="button"
              aria-pressed={!showPlan}
              onClick={() => setKeyMode(true)}
              className="cursor-pointer rounded-lg px-2 py-2 text-sm font-medium text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm"
            >
              Clave de API
            </button>
          </div>
        )}

        {showPlan ? (
          <>
            <LocalChatGPTSettings chatgpt={chatgpt} />
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeSettings}
                className="cursor-pointer rounded-xl px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cerrar
              </button>
              {chatgpt.model && (
                <button
                  type="button"
                  disabled={chatgpt.busy}
                  onClick={() => {
                    onChange(null);
                    closeSettings();
                  }}
                  className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  Usar plan de ChatGPT
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p id={`${id}-help`} className="mt-1 text-sm leading-6 text-slate-600">
              Usa una clave de la consola del proveedor elegido. Se borra al recargar la página.
            </p>

            <form method="dialog" onSubmit={handleSubmit} className="mt-4">
              <label htmlFor={`${id}-provider`} className="block text-sm font-medium">Proveedor</label>
              <select
                id={`${id}-provider`}
                value={provider}
                onChange={(event) => {
                  const nextProvider = event.currentTarget.value;
                  if (!isAiProvider(nextProvider)) return;
                  setProvider(nextProvider);
                  if (input.current) {
                    input.current.value = '';
                    input.current.setCustomValidity('');
                  }
                }}
                className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
              >
                {Object.entries(AI_PROVIDERS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
              </select>
              <label htmlFor={`${id}-key`} className="mt-4 block text-sm font-medium">
                Clave de API
              </label>
              <input
                ref={input}
                id={`${id}-key`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                maxLength={AI_API_KEY_MAX_LENGTH}
                required
                placeholder={activeProvider === provider ? 'Pega otra clave para reemplazarla' : 'Pega tu clave de API'}
                onInput={(event) => event.currentTarget.setCustomValidity('')}
                className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-base outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
              />
              <a
                href={AI_PROVIDERS[provider].keysUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block rounded text-sm font-medium text-indigo-700 underline underline-offset-2"
              >
                Obtener clave de {AI_PROVIDERS[provider].name}
              </a>
              {activeProvider && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-slate-600">En uso en esta sesión · {AI_PROVIDERS[activeProvider].name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(null);
                      closeSettings();
                    }}
                    className="cursor-pointer rounded text-slate-700 underline underline-offset-2 hover:text-indigo-700"
                  >
                    Quitar clave
                  </button>
                </div>
              )}
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={closeSettings}
                  className="cursor-pointer rounded-xl px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Usar clave
                </button>
              </div>
            </form>
          </>
        )}
      </dialog>
    </>
  );
}
