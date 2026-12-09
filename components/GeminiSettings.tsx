'use client';

import { useId, useRef, type FormEvent } from 'react';
import { UserRound } from 'lucide-react';
import { GEMINI_API_KEY_MAX_LENGTH, isGeminiApiKey } from '@/lib/gemini-key';

interface GeminiSettingsProps {
  hasKey: boolean;
  onChange: (apiKey: string | null) => void;
}

export function GeminiSettings({ hasKey, onChange }: GeminiSettingsProps) {
  const id = useId();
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
    if (!isGeminiApiKey(apiKey)) {
      field.setCustomValidity('Pega una clave de Gemini válida, sin espacios.');
      field.reportValidity();
      return;
    }

    onChange(apiKey);
    closeSettings();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label="Configurar clave de Gemini"
        aria-haspopup="dialog"
        title="Configurar clave de Gemini"
        onClick={() => {
          dialog.current?.showModal();
          input.current?.focus();
        }}
        className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <UserRound aria-hidden="true" className="size-5" />
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-help`}
        onClose={() => {
          if (input.current) {
            input.current.value = '';
            input.current.setCustomValidity('');
          }
          trigger.current?.focus();
        }}
        className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/35 sm:p-6"
      >
        <h2 id={`${id}-title`} className="text-lg font-semibold">Clave de Gemini</h2>
        <p id={`${id}-help`} className="mt-1 text-sm leading-6 text-slate-600">
          La API de Skill Atlas usa tu clave para consultar Gemini. La clave se borra al recargar la página.
        </p>

        <form method="dialog" onSubmit={handleSubmit} className="mt-4">
          <label htmlFor={`${id}-key`} className="block text-sm font-medium">
            Clave de API
          </label>
          <input
            ref={input}
            id={`${id}-key`}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            maxLength={GEMINI_API_KEY_MAX_LENGTH}
            required
            placeholder={hasKey ? 'Pega otra clave para reemplazarla' : 'Pega tu clave de Gemini'}
            onInput={(event) => event.currentTarget.setCustomValidity('')}
            className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3 text-base outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
            {hasKey ? (
              <>
                <span className="text-slate-600">Clave configurada para esta sesión</span>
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
              </>
            ) : (
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
                className="rounded font-medium text-indigo-700 underline underline-offset-2"
              >
                Obtener una clave en Google AI Studio
              </a>
            )}
          </div>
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
      </dialog>
    </>
  );
}
