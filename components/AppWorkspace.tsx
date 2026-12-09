'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Compass,
  Loader2,
  Copy,
  Check,
  BookOpen,
  Library,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Search,
  X,
} from 'lucide-react';
import { MapCanvas } from './MapCanvas';
import { AllSourcesModal } from './AllSourcesModal';
import { EstimateSummary } from './EstimateSummary';
import { StudyModeModal } from './StudyModeModal';
import { ExploreModal } from './ExploreModal';
import { BookCover } from './BookCover';
import { AiSettings } from './AiSettings';
import { useLocalChatGPT } from '@/hooks/use-local-chatgpt';
import { AI_PROVIDERS, type AiCredential } from '@/lib/ai-providers';
import { getApiUrl } from '@/lib/api-url';
import { generateMasterMarkdown, getUnitSources } from '@/lib/curriculum-engine';
import { displayFont, monoFont } from '@/lib/fonts';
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

  const [topicInput, setTopicInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [aiCredential, setAiCredential] = useState<AiCredential | null>(null);
  const chatgpt = useLocalChatGPT();
  const chatgptModel = aiCredential ? undefined : chatgpt.model;
  const [copiedMap, setCopiedMap] = useState(false);
  const [showAllSources, setShowAllSources] = useState(false);
  const [showStudyMode, setShowStudyMode] = useState(false);
  const [showExplore, setShowExplore] = useState(false);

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

  function handleCopyCompleteMap() {
    const md = generateMasterMarkdown(activeCurriculum);
    navigator.clipboard.writeText(md).catch(() => {});
    setCopiedMap(true);
    setTimeout(() => setCopiedMap(false), 2000);
  }

  function openSavedMaps() {
    setShowExplore(false);
    setShowAllSources(false);
    setShowStudyMode(false);
    savedMapsDialog.current?.showModal();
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

  const activeNav = showAllSources ? 'biblioteca' : showExplore ? 'explorar' : 'mapas';
  const displayLevel = getDisplayLevel(activeCurriculum);
  const displayDuration = getDisplayDuration(activeCurriculum);

  return (
    <div className="min-h-screen bg-[#f8f9fc] flex flex-col">
      {/* Clean Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200/80">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 lg:py-0 lg:h-16 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 lg:gap-5">
          {/* Left: Brand + Borderless Navigation Links (underline flush to header bottom) */}
          <div className="flex items-center lg:self-stretch gap-4 sm:gap-5 shrink-0">
            <div className="flex items-center gap-2.5 whitespace-nowrap">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-sm ring-1 ring-inset ring-white/20">
                <Compass className="w-5 h-5 stroke-[2.2]" />
              </span>
              <span className={`${displayFont.className} text-lg font-bold tracking-tight text-slate-900`}>
                Skill<span className="text-indigo-600">Atlas</span>
              </span>
            </div>

            <span className="hidden sm:block w-px h-5 bg-slate-200" aria-hidden="true" />

            <nav
              aria-label="Navegación principal"
              className="hidden sm:flex items-stretch self-stretch gap-1"
            >
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={openSavedMaps}
                className={`relative flex items-center px-2.5 text-sm transition-colors whitespace-nowrap cursor-pointer ${
                  activeNav === 'mapas'
                    ? 'font-semibold text-indigo-600'
                    : 'font-medium text-slate-600 hover:text-slate-900'
                }`}
              >
                Mis Mapas
                {activeNav === 'mapas' && (
                  <span className="absolute inset-x-1 bottom-0 h-[2.5px] bg-indigo-600 rounded-t-full" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowExplore(true)}
                className={`relative flex items-center px-2.5 text-sm transition-colors whitespace-nowrap cursor-pointer ${
                  activeNav === 'explorar'
                    ? 'font-semibold text-indigo-600'
                    : 'font-medium text-slate-600 hover:text-slate-900'
                }`}
              >
                Explorar
                {activeNav === 'explorar' && (
                  <span className="absolute inset-x-1 bottom-0 h-[2.5px] bg-indigo-600 rounded-t-full" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowAllSources(true)}
                className={`relative flex items-center px-2.5 text-sm transition-colors whitespace-nowrap cursor-pointer ${
                  activeNav === 'biblioteca'
                    ? 'font-semibold text-indigo-600'
                    : 'font-medium text-slate-600 hover:text-slate-900'
                }`}
              >
                Biblioteca
                {activeNav === 'biblioteca' && (
                  <span className="absolute inset-x-1 bottom-0 h-[2.5px] bg-indigo-600 rounded-t-full" />
                )}
              </button>
            </nav>
          </div>

          {/* Center: Topic Search / Map Generator */}
          <form
            onSubmit={handleGenerateMap}
            className="order-3 lg:order-2 w-full lg:flex-1 lg:max-w-lg flex items-center gap-2"
          >
            <label htmlFor="topic-map-input" className="sr-only">
              ¿Qué quieres aprender?
            </label>
            <div className="relative flex-1 min-w-0">
              <Search
                aria-hidden="true"
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                id="topic-map-input"
                type="text"
                value={topicInput}
                onChange={(e) => {
                  setTopicInput(e.target.value);
                  if (createError) setCreateError(null);
                }}
                disabled={isCreating}
                placeholder="¿Qué quieres aprender? Ej: Finanzas, Rust..."
                className="w-full h-10 pl-10 pr-3.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>
            <button
              type="submit"
              disabled={isCreating}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 sm:px-5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {isCreating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creando...
                </>
              ) : (
                'Crear mapa'
              )}
            </button>
          </form>

          {/* Right: Copy, save and provider settings */}
          <div className="order-2 lg:order-3 flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCompleteMap}
              aria-label={copiedMap ? 'Mapa copiado' : 'Copiar mapa'}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedMap ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4 text-slate-500" />
              )}
              <span className="hidden min-[375px]:inline">{copiedMap ? 'Copiado' : 'Copiar mapa'}</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={`Guardado en la cuenta de ${user.email || user.displayName || 'usuario'}. Pulsa para salir`}
                aria-label="Mapa guardado en tu cuenta (cerrar sesión)"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-sm font-medium text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50/70 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookmarkCheck className="w-4 h-4" />
                <span className="hidden sm:inline">Guardado</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleSignIn()}
                aria-label="Guardar tus mapas con Google"
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
              >
                <Bookmark className="w-4 h-4 text-slate-500" />
                <span className="hidden sm:inline">{authLoading ? '...' : 'Guardar'}</span>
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

        {/* Mobile Compact Nav Row (underline flush to bottom border) */}
        <nav
          aria-label="Navegación móvil"
          className="sm:hidden border-t border-slate-100 px-4 flex items-stretch gap-5"
        >
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={openSavedMaps}
            className={`relative py-2.5 text-sm cursor-pointer ${
              activeNav === 'mapas' ? 'font-semibold text-indigo-600' : 'font-medium text-slate-600'
            }`}
          >
            Mis Mapas
            {activeNav === 'mapas' && (
              <span className="absolute inset-x-0 bottom-0 h-[2.5px] bg-indigo-600 rounded-t-full" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowExplore(true)}
            className={`relative py-2.5 text-sm cursor-pointer ${
              activeNav === 'explorar' ? 'font-semibold text-indigo-600' : 'font-medium text-slate-600'
            }`}
          >
            Explorar
            {activeNav === 'explorar' && (
              <span className="absolute inset-x-0 bottom-0 h-[2.5px] bg-indigo-600 rounded-t-full" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowAllSources(true)}
            className={`relative py-2.5 text-sm cursor-pointer ${
              activeNav === 'biblioteca' ? 'font-semibold text-indigo-600' : 'font-medium text-slate-600'
            }`}
          >
            Biblioteca
            {activeNav === 'biblioteca' && (
              <span className="absolute inset-x-0 bottom-0 h-[2.5px] bg-indigo-600 rounded-t-full" />
            )}
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-8 sm:pt-12 sm:pb-10 space-y-6">
        {createError && (
          <p
            role="alert"
            className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 leading-relaxed"
          >
            {createError}
          </p>
        )}

        {/* Map Title Row */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <h1
              className={`${displayFont.className} text-2xl sm:text-[32px] font-bold leading-tight tracking-tight text-slate-900 text-balance`}
            >
              {activeCurriculum.title}
            </h1>

            <p className="text-sm sm:text-base text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                <span className={`${monoFont.className} text-slate-800 font-medium tabular-nums`}>
                  {activeCurriculum.units.length}
                </span>{' '}
                pasos
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <span className={`${monoFont.className} text-slate-800 font-medium tabular-nums`}>
                  {activeCurriculum.blocks.length}
                </span>{' '}
                temas
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <span className={`${monoFont.className} text-slate-800 font-medium tabular-nums`}>
                  {activeCurriculum.sources.length}
                </span>{' '}
                libros y fuentes
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Nivel: <span className="text-slate-700 font-medium">{displayLevel}</span>
              </span>
              <span aria-hidden="true">·</span>
              <EstimateSummary key={activeCurriculum.id} duration={displayDuration} />
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAllSources(true)}
              className="inline-flex items-center gap-2 h-10 px-4 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors whitespace-nowrap shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-pointer"
            >
              <Library className="w-4 h-4 text-slate-600" />
              Ver biblioteca del mapa ({activeCurriculum.sources.length})
            </button>

            <button
              type="button"
              onClick={() => setShowStudyMode(true)}
              className="inline-flex items-center gap-2 h-10 px-4 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors whitespace-nowrap shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-indigo-600" />
              Modo Estudio
            </button>
          </div>
        </div>

        {/* Hero Visual Map */}
        <MapCanvas
          key={activeCurriculum.id}
          curriculum={activeCurriculum}
          selectedUnitId={selectedUnit?.id ?? 'U1'}
          onSelectUnit={(uid) => setSelectedUnitId(uid)}
        />

        {/* Clean 2-Column Detail Panel for the Selected Step */}
        {selectedUnit && (
          <section
            aria-label={`Paso ${selectedIndex + 1} de ${activeCurriculum.units.length}: ${selectedUnit.title}`}
            className="bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-7 space-y-6"
          >
            <div className="pb-5 border-b border-slate-100 space-y-1.5">
              <h2 className={`${displayFont.className} text-xl sm:text-2xl font-bold text-slate-900 leading-snug`}>
                Paso {selectedIndex + 1} de {activeCurriculum.units.length} · {selectedUnit.title}
              </h2>
              <p className="text-base text-slate-600 leading-relaxed max-w-[78ch]">
                {selectedUnit.summary}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10">
              {/* Left Column: Topics wrapped in crisp individual cards */}
              <div className="space-y-3.5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Qué aprenderás en este paso ·{' '}
                  <span className="font-normal text-slate-500">
                    {selectedBlocks.length} {selectedBlocks.length === 1 ? 'tema' : 'temas'}
                  </span>
                </h3>
                <ol className="space-y-3">
                  {selectedBlocks.map((block, idx) => (
                    <li
                      key={block.id}
                      className="rounded-xl bg-white border border-slate-200/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex items-start gap-3"
                    >
                      <span
                        className={`${monoFont.className} text-sm font-semibold text-slate-400 tabular-nums shrink-0 pt-0.5`}
                      >
                        {idx + 1}.
                      </span>
                      <div className="min-w-0 space-y-1">
                        <p className="text-base font-semibold text-slate-900 leading-snug">
                          {block.title}
                        </p>
                        <p className="text-sm text-slate-600 leading-relaxed">
                          {block.competencies}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Right Column: Unified Books & Sources list with inline labels under each author */}
              <div className="space-y-3.5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Libros y fuentes recomendados ·{' '}
                  <span className="font-normal text-slate-500">
                    {selectedUnitSources.closedPdfs.length + selectedUnitSources.autoAi.length}{' '}
                    recursos
                  </span>
                </h3>

                <ul className="space-y-3">
                  {[...selectedUnitSources.closedPdfs, ...selectedUnitSources.autoAi].map((src) => {
                    const isOnlineFree = src.kind === 'AUTO_IA';
                    return (
                      <li
                        key={src.id}
                        className="rounded-xl bg-white border border-slate-200/90 p-3.5 sm:p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex items-center justify-between gap-3.5"
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <BookCover source={src} size="card" />
                          <div className="min-w-0 flex-1 h-[72px] flex flex-col justify-between">
                            <div className="min-w-0 space-y-0.5">
                              <p
                                title={src.title}
                                className="text-sm font-semibold text-slate-900 leading-[1.35] tracking-[-0.01em] truncate"
                              >
                                {src.title}
                              </p>
                              <p
                                title={src.authorYear}
                                className="text-[13px] text-slate-500 leading-[1.35] truncate"
                              >
                                {src.authorYear}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {isOnlineFree ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium leading-tight rounded-md bg-emerald-50/80 text-emerald-700 border border-emerald-200/80">
                                  Disponible online gratis
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium leading-tight rounded-md bg-slate-50 text-slate-600 border border-slate-200/90">
                                  Libro a conseguir
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {src.url && (
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Abrir recurso
                            <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </section>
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

      {/* Complete Books & Sources Modal */}
      <AllSourcesModal
        open={showAllSources}
        curriculum={activeCurriculum}
        onClose={() => setShowAllSources(false)}
      />

      {/* Study Mode Modal */}
      {selectedUnit && (
        <StudyModeModal
          open={showStudyMode}
          stepNumber={selectedIndex + 1}
          totalSteps={activeCurriculum.units.length}
          curriculumTitle={activeCurriculum.title}
          unit={selectedUnit}
          blocks={selectedBlocks}
          closedBooks={selectedUnitSources.closedPdfs}
          openSources={selectedUnitSources.autoAi}
          onClose={() => setShowStudyMode(false)}
        />
      )}

      {/* Explore Disciplines Modal */}
      <ExploreModal
        open={showExplore}
        onClose={() => setShowExplore(false)}
        onSelectTopic={(topic) => {
          setTopicInput(topic);
          setCreateError(null);
        }}
      />
    </div>
  );
}
