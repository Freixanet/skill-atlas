'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Compass,
  Loader2,
  Copy,
  Check,
  Library,
  Bookmark,
  BookmarkCheck,
  X,
} from 'lucide-react';
import { MapCanvas } from './MapCanvas';
import { AllSourcesModal } from './AllSourcesModal';
import { EstimateSummary } from './EstimateSummary';
import { StepDetails } from './StepDetails';
import { ExploreModal } from './ExploreModal';
import { AiSettings } from './AiSettings';
import { useCopyText } from '@/hooks/use-copy-text';
import { useLocalChatGPT } from '@/hooks/use-local-chatgpt';
import { AI_PROVIDERS, type AiCredential } from '@/lib/ai-providers';
import { getApiUrl } from '@/lib/api-url';
import { generateMasterMarkdown, getUnitSources } from '@/lib/curriculum-engine';
import { displayFont } from '@/lib/fonts';
import {
  auth,
  createCurriculumDoc,
  loadUserCurricula,
  logOut,
  signInWithGoogle,
} from '@/lib/firebase';
import { DEMO_CURRICULUM } from '@/lib/seed-data';
import type { Curriculum } from '@/lib/types';

const LOCAL_STORAGE_KEY = 'sin_huecos_curricula_v1';

function getDisplayLevel(curriculum: Curriculum): string {
  if (curriculum.level) return curriculum.level;
  if (curriculum.lane === 'A') return 'Fundamentos';
  if (curriculum.lane === 'B') return 'Intermedio';
  return 'Avanzado';
}

function getDisplayDuration(curriculum: Curriculum): string {
  if (curriculum.estimatedDuration) return curriculum.estimatedDuration;
  if (curriculum.lane === 'A') return '1 semana';
  if (curriculum.lane === 'B') return '4 semanas';
  return `${Math.max(6, curriculum.units.length * 2)} semanas`;
}

export function AppWorkspace() {
  const [curricula, setCurricula] = useState<Curriculum[]>([DEMO_CURRICULUM]);
  const [mapsHydrated, setMapsHydrated] = useState(false);
  const [activeCurriculumId, setActiveCurriculumId] = useState<string>(DEMO_CURRICULUM.id);
  const [selectedUnitId, setSelectedUnitId] = useState<string>(DEMO_CURRICULUM.units[0]?.id || 'U1');
  const savedMapsDialog = useRef<HTMLDialogElement>(null);
  const libraryDialog = useRef<HTMLDialogElement>(null);
  const exploreDialog = useRef<HTMLDialogElement>(null);
  const topicField = useRef<HTMLInputElement>(null);

  const [topicInput, setTopicInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [aiCredential, setAiCredential] = useState<AiCredential | null>(null);
  const chatgpt = useLocalChatGPT();
  const chatgptModel = aiCredential ? undefined : chatgpt.model;
  const { copy: copyMap, result: copyMapResult } = useCopyText();
  const [showAllSources, setShowAllSources] = useState(false);

  // Optional Google Cloud Sync
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const activeCurriculum = useMemo(
    () => curricula.find((c) => c.id === activeCurriculumId) ?? curricula[0] ?? DEMO_CURRICULUM,
    [curricula, activeCurriculumId]
  );

  // Hydrate saved maps from localStorage (preserving fresh demo covers, short summaries, level & duration)
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Curriculum[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const hydrated = parsed.map((c) => {
              if (c.id !== DEMO_CURRICULUM.id) return c;
              const seedSourceById = new Map(DEMO_CURRICULUM.sources.map((s) => [s.id, s]));
              const shortById = new Map(DEMO_CURRICULUM.units.map((u) => [u.id, u.shortSummary]));
              return {
                ...c,
                level: c.level ?? DEMO_CURRICULUM.level,
                estimatedDuration: c.estimatedDuration ?? DEMO_CURRICULUM.estimatedDuration,
                sources: c.sources.map((s) => {
                  const fresh = seedSourceById.get(s.id);
                  return {
                    ...s,
                    title: fresh?.title ?? s.title,
                    authorYear: fresh?.authorYear ?? s.authorYear,
                    coverUrl: s.coverUrl ?? fresh?.coverUrl,
                  };
                }),
                units: c.units.map((u) => ({
                  ...u,
                  shortSummary: u.shortSummary ?? shortById.get(u.id),
                })),
              };
            });
            setCurricula(hydrated);
            setActiveCurriculumId(hydrated[0].id);
            setSelectedUnitId(hydrated[0].units[0]?.id || 'U1');
          }
        }
      } catch {
        // Keep seed map if localStorage is unreadable
      }
      setMapsHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save maps locally
  useEffect(() => {
    if (!mapsHydrated) return;
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(curricula));
    } catch {
      // Ignore quota errors
    }
  }, [curricula, mapsHydrated]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load saved cloud maps when signed in
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    let cancelled = false;

    const run = async () => {
      try {
        const remote = await loadUserCurricula(uid);
        if (cancelled) return;
        if (remote.length > 0) {
          setCurricula(remote);
          setActiveCurriculumId(remote[0].id);
          setSelectedUnitId(remote[0].units[0]?.id || 'U1');
        }
      } catch {
        // Keep local maps if cloud load fails
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
  }, [authReady, uid]);

  const saveNewCurriculumToCloud = useCallback(
    async (created: Curriculum) => {
      if (!uid || created.isDemo) return;
      try {
        await createCurriculumDoc(created, uid);
      } catch {
        // Local persistence still preserves the generated map
      }
    },
    [uid]
  );

  async function handleGenerateMap(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = topicInput.trim();
    if (!cleaned) {
      setCreateError('Escribe un tema o disciplina para generar el mapa.');
      return;
    }

    setIsCreating(true);
    setCreateError(null);
    try {
      const url = getApiUrl('/api/orchestrator/create');
      if (!url) throw new Error('La generación de mapas todavía no está disponible en este despliegue.');

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(aiCredential ? { Authorization: `${AI_PROVIDERS[aiCredential.provider].scheme} ${aiCredential.apiKey}` } : {}),
          ...(chatgptModel ? { 'X-Skill-Atlas-ChatGPT': chatgptModel } : {}),
          ...(chatgptModel && chatgpt.reasoningEffort ? { 'X-Skill-Atlas-ChatGPT-Effort': chatgpt.reasoningEffort } : {}),
        },
        body: JSON.stringify({ topic: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar el mapa.');
      }

      const created: Curriculum = {
        ...(data.curriculum as Curriculum),
        ownerId: uid || 'local-user',
        isDemo: false,
      };

      setCurricula((prev) => [created, ...prev]);
      setActiveCurriculumId(created.id);
      setSelectedUnitId(created.units[0]?.id || 'U1');
      setTopicInput('');

      if (uid) {
        void saveNewCurriculumToCloud(created);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Error al generar el mapa.');
    } finally {
      setIsCreating(false);
    }
  }

  function chooseTopic(topic: string) {
    setTopicInput(topic);
    setCreateError(null);
    exploreDialog.current?.close();
    topicField.current?.focus();
  }

  function selectSavedMap(curriculum: Curriculum) {
    if (curriculum.id !== activeCurriculum.id) {
      setActiveCurriculumId(curriculum.id);
      setSelectedUnitId(curriculum.units[0]?.id || 'U1');
    }
    savedMapsDialog.current?.close();
  }

  async function handleSignIn() {
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google Sign-In failed:', err);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    try {
      await logOut();
    } catch (err) {
      console.error('Sign-Out failed:', err);
    }
  }

  // Selected step details
  const selectedIndex = Math.max(
    0,
    activeCurriculum.units.findIndex((u) => u.id === selectedUnitId)
  );
  const selectedUnit = activeCurriculum.units[selectedIndex] ?? activeCurriculum.units[0];

  const selectedBlocks = useMemo(() => {
    if (!selectedUnit) return [];
    return selectedUnit.blockIds
      .map((bid) => activeCurriculum.blocks.find((b) => b.id === bid))
      .filter((b): b is NonNullable<typeof b> => Boolean(b));
  }, [selectedUnit, activeCurriculum.blocks]);

  const selectedUnitSources = useMemo(() => {
    if (!selectedUnit) return { closedPdfs: [], autoAi: [] };
    return getUnitSources(selectedUnit.id, activeCurriculum.sources, activeCurriculum.blocks);
  }, [selectedUnit, activeCurriculum.sources, activeCurriculum.blocks]);

  const displayLevel = getDisplayLevel(activeCurriculum);
  const displayDuration = getDisplayDuration(activeCurriculum);

  return (
    <div className="min-h-screen bg-[#f8f9fc] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-6 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-x-5 lg:px-8">
          <div className="flex items-center gap-1.5 sm:gap-3">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="hidden size-8 items-center justify-center rounded-lg bg-indigo-600 text-white min-[360px]:flex">
                <Compass aria-hidden="true" className="size-[18px]" />
              </span>
              <span className={`${displayFont.className} text-base font-bold tracking-tight text-slate-900 sm:text-lg`}>
                Skill<span className="text-indigo-600">Atlas</span>
              </span>
            </div>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => savedMapsDialog.current?.showModal()}
              className="min-h-10 cursor-pointer whitespace-nowrap rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
            >
              Mis Mapas
            </button>
          </div>

          <form
            onSubmit={handleGenerateMap}
            className="col-span-2 row-start-2 mx-auto flex w-full max-w-[38rem] items-center gap-1.5 sm:gap-2 lg:col-span-1 lg:col-start-2 lg:row-start-1"
          >
            <label htmlFor="topic-map-input" className="sr-only">¿Qué quieres aprender?</label>
            <input
              ref={topicField}
              id="topic-map-input"
              type="text"
              value={topicInput}
              onChange={(event) => {
                setTopicInput(event.currentTarget.value);
                if (createError) setCreateError(null);
              }}
              disabled={isCreating}
              placeholder="Tema"
              className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-base text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:text-sm"
            />
            <button
              type="submit"
              disabled={isCreating}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-600 px-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-500 sm:px-4"
            >
              {isCreating ? <><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Creando…</> : 'Crear mapa'}
            </button>
            <button
              type="button"
              disabled={isCreating}
              aria-haspopup="dialog"
              onClick={() => exploreDialog.current?.showModal()}
              className="min-h-10 shrink-0 cursor-pointer rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Ideas
            </button>
          </form>

          <div className="col-start-2 row-start-1 flex items-center gap-1 sm:gap-2 lg:col-start-3">
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={`Guardado en la cuenta de ${user.email || user.displayName || 'usuario'}. Pulsa para salir`}
                aria-label="Mapa guardado en tu cuenta (cerrar sesión)"
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <BookmarkCheck aria-hidden="true" className="size-4" />
                <span className="hidden sm:inline">Guardado</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleSignIn()}
                aria-label="Guardar tus mapas con Google"
                title="Guardar tus mapas con Google"
                className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed"
              >
                <Bookmark aria-hidden="true" className="size-4" />
                <span className="hidden sm:inline">{authLoading ? 'Conectando…' : 'Guardar'}</span>
              </button>
            )}
            <AiSettings
              activeProvider={aiCredential?.provider ?? null}
              chatgpt={chatgpt}
              onChange={(credential) => {
                setAiCredential(credential);
                setCreateError(null);
              }}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1360px] flex-1 space-y-5 px-3 pb-8 pt-6 sm:px-6 sm:pt-8 lg:px-8">
        {createError && (
          <p
            role="alert"
            className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 leading-relaxed"
          >
            {createError}
          </p>
        )}

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[22rem] space-y-1.5">
            <h1 className={`${displayFont.className} text-2xl font-bold leading-tight tracking-tight text-slate-900 wrap-anywhere sm:text-[32px]`}>
              {activeCurriculum.title}
            </h1>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-slate-600">
              <span>{activeCurriculum.units.length} {activeCurriculum.units.length === 1 ? 'paso' : 'pasos'}</span>
              <span>{displayLevel}</span>
              <EstimateSummary key={activeCurriculum.id} duration={displayDuration} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => {
                libraryDialog.current?.showModal();
                setShowAllSources(true);
              }}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Library aria-hidden="true" className="size-4" /> Biblioteca
            </button>
            <button
              type="button"
              onClick={() => void copyMap(generateMasterMarkdown(activeCurriculum))}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Copy aria-hidden="true" className="size-4" /> Copiar mapa
            </button>
          </div>
        </div>
        {copyMapResult === 'copied' && <p role="status" className="text-sm text-emerald-700">Mapa copiado.</p>}
        {copyMapResult === 'error' && <p role="alert" className="text-sm text-red-700">No se pudo copiar el mapa. Comprueba el permiso del portapapeles.</p>}

        <MapCanvas
          key={activeCurriculum.id}
          curriculum={activeCurriculum}
          selectedUnitId={selectedUnit?.id ?? 'U1'}
          onSelectUnit={setSelectedUnitId}
        />

        {selectedUnit && (
          <StepDetails
            key={`${activeCurriculum.id}:${selectedUnit.id}`}
            unit={selectedUnit}
            stepNumber={selectedIndex + 1}
            totalSteps={activeCurriculum.units.length}
            curriculumTitle={activeCurriculum.title}
            blocks={selectedBlocks}
            sources={[...selectedUnitSources.closedPdfs, ...selectedUnitSources.autoAi]}
          />
        )}
      </main>

      <dialog
        ref={savedMapsDialog}
        aria-labelledby="saved-maps-title"
        className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/35 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="saved-maps-title" className="text-lg font-semibold">Mis mapas</h2>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Cerrar mis mapas"
              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </form>
        </div>
        <ul className="mt-3 space-y-1">
          {curricula.map((curriculum) => (
            <li key={curriculum.id}>
              <button
                type="button"
                aria-current={curriculum.id === activeCurriculum.id ? 'true' : undefined}
                onClick={() => selectSavedMap(curriculum)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-[current=true]:bg-indigo-50 aria-[current=true]:text-indigo-700"
              >
                <span className="min-w-0 break-words">{curriculum.title}</span>
                {curriculum.id === activeCurriculum.id && <Check aria-hidden="true" className="size-4 shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
      </dialog>

      <AllSourcesModal
        dialogRef={libraryDialog}
        open={showAllSources}
        curriculum={activeCurriculum}
        onClose={() => setShowAllSources(false)}
      />
      <ExploreModal dialogRef={exploreDialog} onSelectTopic={chooseTopic} />
    </div>
  );
}
