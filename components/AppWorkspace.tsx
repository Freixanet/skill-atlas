'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Lightbulb,
  Loader2,
  Copy,
  Check,
  Library,
  BookOpen,
  Bookmark,
  X,
} from 'lucide-react';
import { MapCanvas } from './MapCanvas';
import { AllSourcesModal } from './AllSourcesModal';
import { EstimateSummary } from './EstimateSummary';
import { StepDetails } from './StepDetails';
import { ExploreModal } from './ExploreModal';
import { AiSettings } from './AiSettings';
import { LearningDialog, type LearningRequest } from './LearningDialog';
import { useCopyText } from '@/hooks/use-copy-text';
import { useLocalChatGPT } from '@/hooks/use-local-chatgpt';
import { AI_PROVIDERS, type AiCredential } from '@/lib/ai-providers';
import { getApiUrl } from '@/lib/api-url';
import { detectInputLane, generateHandoffPrompt, generateMasterMarkdown, getUnitSources, parseMasterMarkdown } from '@/lib/curriculum-engine';
import { cumulativeDue, isAvailable, normalizedCommand, openExamination, pruneOptionalBranch, studyCommands } from '@/lib/learning-session';
import { brandFont } from '@/lib/fonts';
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
const iconButton = 'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50';
const learningActionLabels = {
  exam: 'Abrir examen ciego',
  cumulative: 'Abrir corte acumulativo',
  complete: 'Ver sesión cerrada',
};

function getDisplayDuration(curriculum: Curriculum): string {
  if (curriculum.estimatedDuration) return curriculum.estimatedDuration;
  if (curriculum.lane === 'A') return '2–5 minutos';
  if (curriculum.lane === 'B') return '15–30 minutos';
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
  const importDialog = useRef<HTMLDialogElement>(null);
  const topicField = useRef<HTMLInputElement>(null);

  const [topicInput, setTopicInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [learningTarget, setLearningTarget] = useState<{ mapId: string; unitId: string; automatic?: string } | null>(null);
  const [aiCredential, setAiCredential] = useState<AiCredential | null>(null);
  const chatgpt = useLocalChatGPT();
  const chatgptModel = aiCredential ? undefined : chatgpt.model;
  const { copy: copyMap, result: copyMapResult } = useCopyText();
  const [showAllSources, setShowAllSources] = useState(false);

  // Optional Google Cloud Sync
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [cloudMessage, setCloudMessage] = useState<string>();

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
            setSelectedUnitId(hydrated[0].activeUnitId || hydrated[0].units[0]?.id || 'U1');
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
      queueMicrotask(() => setStorageError('El almacenamiento local está lleno. Copia el Archivo Maestro para conservar este avance.'));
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
    if (!authReady || !uid || !mapsHydrated) return;
    let cancelled = false;

    const run = async () => {
      try {
        const remote = await loadUserCurricula(uid);
        if (cancelled) return;
        setCurricula(local => {
          const merged = new Map(local.map(map => [map.id, map]));
          for (const map of remote) if ((merged.get(map.id)?.updatedAtIso ?? '') < map.updatedAtIso) merged.set(map.id, map);
          return [...merged.values()];
        });
      } catch {
        if (!cancelled) setStorageError('Google no pudo cargar tus mapas. Puedes seguir utilizando las copias locales.');
      }
    };
    void run();

    return () => {
      cancelled = true;
    };
  }, [authReady, mapsHydrated, uid]);

  const saveNewCurriculumToCloud = useCallback(
    async (created: Curriculum) => {
      if (!uid || created.ownerId !== uid || created.isDemo) return;
      try {
        await createCurriculumDoc(created, uid);
      } catch {
        setStorageError('Google no pudo sincronizar este avance. Está disponible en el dispositivo mientras haya espacio local.');
      }
    },
    [uid]
  );

  const request = useCallback<LearningRequest>(async (endpoint, body, signal) => {
    const url = getApiUrl(`/api/orchestrator/${endpoint}`);
    if (!url) throw new Error('El servidor de aprendizaje no está configurado.');
    const response = await fetch(url, {
      method: 'POST', signal,
      headers: {
        'Content-Type': 'application/json',
        ...(aiCredential ? { Authorization: `${AI_PROVIDERS[aiCredential.provider].scheme} ${aiCredential.apiKey}` } : {}),
        ...(chatgptModel ? { 'X-Skill-Atlas-ChatGPT': chatgptModel } : {}),
        ...(chatgptModel && chatgpt.reasoningEffort ? { 'X-Skill-Atlas-ChatGPT-Effort': chatgpt.reasoningEffort } : {}),
      },
      body: JSON.stringify(body),
    });
    if (response.status === 413) throw new Error('Los adjuntos superan el límite del servidor. Prueba con extractos del paso.');
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error ?? 'El servidor no pudo completar la solicitud.');
    return data;
  }, [aiCredential, chatgptModel, chatgpt.reasoningEffort]);

  function saveCurriculum(curriculum: Curriculum, activate = false) {
    setCurricula(previous => activate
      ? [curriculum, ...previous.filter(item => item.id !== curriculum.id)]
      : previous.map(item => item.id === curriculum.id ? curriculum : item));
    if (activate) setActiveCurriculumId(curriculum.id);
    if (activate || curriculum.id === activeCurriculum.id) setSelectedUnitId(curriculum.activeUnitId);
    void saveNewCurriculumToCloud(curriculum);
  }

  function openLearning(curriculum: Curriculum, unitId = curriculum.activeUnitId, automatic?: string) {
    if (cumulativeDue(curriculum) && curriculum.learning?.mode !== 'cumulative') {
      const exam = openExamination(curriculum, 'cumulative');
      saveCurriculum(exam);
      curriculum = exam;
    }
    setLearningTarget({ mapId: curriculum.id, unitId, automatic });
  }

  function openHandoff(curriculum: Curriculum, mode: ReturnType<typeof detectInputLane>['mode'], automatic?: string) {
    const next = mode === 'blind_exam' ? openExamination(curriculum, 'exam')
      : mode === 'cumulative_exam' ? openExamination(curriculum, 'cumulative') : curriculum;
    if (next !== curriculum) saveCurriculum(next);
    openLearning(next, next.activeUnitId, automatic);
  }

  function importMaster(event: React.FormEvent) {
    event.preventDefault();
    const imported = parseMasterMarkdown(importText, uid ?? 'local-user');
    if (!imported.ok) return setImportError(imported.error);
    try {
      const current = curricula.find(item => item.id === imported.curriculum.id);
      const older = Boolean(current && current.updatedAtIso > imported.curriculum.updatedAtIso);
      const clean: Curriculum = {
        ...imported.curriculum, id: older ? `curr_${crypto.randomUUID()}` : imported.curriculum.id,
        updatedAtIso: new Date().toISOString(), isDemo: false,
      };
      const mode = detectInputLane(importText).mode;
      const map = mode === 'blind_exam' ? openExamination(clean, 'exam') : mode === 'cumulative_exam' ? openExamination(clean, 'cumulative') : clean;
      saveCurriculum(map, true);
      importDialog.current?.close();
      setImportText('');
      setImportError(null);
      if (mode !== 'new') openLearning(map);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'No se pudo reanudar este Archivo Maestro.');
    }
  }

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
      const mode = detectInputLane(cleaned).mode;
      const command = studyCommands.find(item => item === normalizedCommand(cleaned));
      if (mode !== 'new' || command) {
        if (command === 'mapa') void copyMap(generateMasterMarkdown(activeCurriculum));
        else openHandoff(activeCurriculum, command === 'examen' ? 'blind_exam' : mode, command === 'examen' ? undefined : command);
        setTopicInput('');
        return;
      }
      const data = await request<{ curriculum: Curriculum }>('create', { topic: cleaned });
      const created: Curriculum = {
        ...data.curriculum,
        ownerId: uid || 'local-user',
        isDemo: false,
      };
      saveCurriculum(created, true);
      setTopicInput('');
      if (created.lane === 'A') openLearning(created, created.activeUnitId, 'start');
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
      setSelectedUnitId(curriculum.activeUnitId || curriculum.units[0]?.id || 'U1');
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

  async function saveActiveMapToGoogle() {
    if (!uid) return;
    const now = new Date().toISOString();
    const map: Curriculum = {
      ...activeCurriculum, ownerId: uid,
      id: activeCurriculum.isDemo ? `curr_${crypto.randomUUID()}` : activeCurriculum.id,
      isDemo: false, updatedAtIso: now,
    };
    setAuthLoading(true);
    setCloudMessage(undefined);
    try {
      await createCurriculumDoc(map, uid);
      setCurricula(previous => [map, ...previous.filter(item => item.id !== map.id)]);
      setActiveCurriculumId(map.id);
      setCloudMessage('Mapa guardado en Google.');
    } catch {
      setStorageError('Google no pudo guardar este mapa. Puedes conservarlo desde «Copiar mapa».');
    } finally {
      setAuthLoading(false);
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

  const displayLevel = activeCurriculum.level?.trim();
  const displayDuration = getDisplayDuration(activeCurriculum);
  const sessionMap = curricula.find(item => item.id === learningTarget?.mapId);
  const session = activeCurriculum.learning;
  const sessionMode = session?.mode;
  const handoff = session?.handoff;
  const canStudySelected = Boolean(selectedUnit && selectedUnit.status !== 'validada' && isAvailable(activeCurriculum, selectedUnit));
  const assessmentMode = sessionMode !== 'study' ? sessionMode : undefined;
  const canOpenLearning = Boolean(assessmentMode || canStudySelected);
  const studyLabel = session?.studyTurn ? 'Retomar estudio' : 'Abrir estudio';
  const learningLabel = assessmentMode ? learningActionLabels[assessmentMode] : studyLabel;
  const saveLabel = user ? 'Guardar este mapa en Google' : 'Guardar tus mapas con Google';

  return (
    <div className="min-h-screen bg-[#f8f9fc] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-6 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-x-5 lg:px-8">
          <span className={`${brandFont.className} whitespace-nowrap text-base font-bold tracking-tight text-slate-900 sm:text-lg`}>
            Skill<span className="text-indigo-600">Atlas</span>
          </span>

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
              className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Lightbulb aria-hidden="true" className="size-4" /> Ideas
            </button>
          </form>

          <div className="col-start-2 row-start-1 flex items-center gap-1 sm:gap-2 lg:col-start-3">
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => savedMapsDialog.current?.showModal()}
              className="min-h-11 cursor-pointer whitespace-nowrap rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
            >
              Mis mapas
            </button>
            <button
              type="button"
              disabled={authLoading}
              aria-busy={authLoading}
              onClick={user ? saveActiveMapToGoogle : handleSignIn}
              aria-label={saveLabel}
              title={saveLabel}
              className={`${iconButton} ${user ? 'text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
            >
              {authLoading ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Bookmark aria-hidden="true" className="size-4" />}
            </button>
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
        {storageError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{storageError}</p>}
        {cloudMessage && <p role="status" className="text-sm text-emerald-700">{cloudMessage}</p>}

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[22rem] space-y-1.5">
            <h1 className="text-2xl font-bold leading-tight text-slate-900 wrap-anywhere sm:text-[32px]">
              {activeCurriculum.title}
            </h1>
            <ul role="list" aria-label="Datos del mapa" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-slate-600">
              <li>{activeCurriculum.units.length} {activeCurriculum.units.length === 1 ? 'paso' : 'pasos'}</li>
              {displayLevel && <li className="inline-flex items-baseline gap-2"><span aria-hidden="true" className="text-slate-400">·</span>{displayLevel}</li>}
              <li className="inline-flex items-baseline gap-2">
                <span aria-hidden="true" className="text-slate-400">·</span>
                <EstimateSummary key={activeCurriculum.id} duration={displayDuration} />
              </li>
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canOpenLearning && !handoff && (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={learningLabel}
                title={learningLabel}
                onClick={() => openLearning(activeCurriculum, session?.history.length ? activeCurriculum.activeUnitId : selectedUnit?.id)}
                className={`${iconButton} border border-indigo-100 bg-indigo-50 text-indigo-800 hover:bg-indigo-100`}
              >
                <BookOpen aria-hidden="true" className="size-[18px]" />
              </button>
            )}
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
              aria-label="Copiar mapa"
              title="Copiar mapa"
              onClick={() => void copyMap(generateMasterMarkdown(activeCurriculum))}
              className={`${iconButton} text-slate-600 hover:bg-slate-100 hover:text-slate-900`}
            >
              {copyMapResult === 'copied' ? <Check aria-hidden="true" className="size-[18px] text-emerald-700" /> : <Copy aria-hidden="true" className="size-[18px]" />}
            </button>
          </div>
        </div>
        {copyMapResult === 'copied' && <p role="status" className="text-sm text-emerald-700">Mapa copiado.</p>}
        {copyMapResult === 'error' && <p role="alert" className="text-sm text-red-700">No se pudo copiar el mapa. Comprueba el permiso del portapapeles.</p>}

        {handoff && (
          <button type="button" onClick={() => openLearning(activeCurriculum)} className="inline-flex min-h-10 items-center rounded-xl bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100">
            {assessmentMode ? learningLabel : 'Retomar en sesión nueva'}
          </button>
        )}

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
            getStudyPrompt={() => generateHandoffPrompt(activeCurriculum, selectedUnit.id === activeCurriculum.activeUnitId ? 'refresh' : 'continue', selectedUnit.id)}
            blocks={selectedBlocks}
            sources={[...selectedUnitSources.closedPdfs, ...selectedUnitSources.autoAi]}
            canCopyStudyPrompt={canOpenLearning}
          />
        )}
        {activeCurriculum.lane === 'C' && !activeCurriculum.learning && !activeCurriculum.isDemo && selectedUnit && selectedUnit.id !== activeCurriculum.units[0]?.id && (
          <details className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">Podar esta rama</summary>
            <p className="my-2 text-slate-600">Crea una copia sin este paso ni los que dependen de él.</p>
            <button type="button" onClick={() => saveCurriculum(pruneOptionalBranch(activeCurriculum, selectedUnit.id), true)} className="min-h-10 rounded-lg bg-indigo-50 px-3 text-sm font-semibold text-indigo-800 hover:bg-indigo-100">Crear ruta reducida</button>
          </details>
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
        <button type="button" onClick={() => {
          savedMapsDialog.current?.close();
          importDialog.current?.showModal();
        }} className="mt-3 min-h-10 rounded-lg px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">Importar Archivo Maestro</button>
        {user && <button type="button" onClick={() => void handleSignOut()} className="mt-3 min-h-10 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100">Cerrar sesión de Google</button>}
      </dialog>

      <dialog ref={importDialog} aria-labelledby="import-title" className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/35">
        <div className="flex items-center justify-between gap-3">
          <h2 id="import-title" className="text-lg font-semibold">Importar Archivo Maestro</h2>
          <form method="dialog"><button type="submit" aria-label="Cerrar importación" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><X aria-hidden="true" className="size-5" /></button></form>
        </div>
        <form onSubmit={importMaster} className="mt-3 space-y-3">
          <label className="block text-sm font-medium">Pega el Archivo Maestro o un traspaso completo<textarea required rows={7} value={importText} onChange={event => setImportText(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm" /></label>
          {importError && <p role="alert" className="text-sm text-red-700">{importError}</p>}
          <button type="submit" className="min-h-10 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700">Importar mapa</button>
        </form>
      </dialog>

      {learningTarget && sessionMap && <LearningDialog key={`${learningTarget.mapId}:${learningTarget.unitId}`} curriculum={sessionMap} unitId={learningTarget.unitId} automatic={learningTarget.automatic} request={request} onChange={saveCurriculum} onClose={() => setLearningTarget(null)} />}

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
