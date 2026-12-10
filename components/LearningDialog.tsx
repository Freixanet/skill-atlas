'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useCopyText } from '@/hooks/use-copy-text';
import { generateMasterMarkdown, getUnitSources } from '@/lib/curriculum-engine';
import { filesForSession, handoffText, normalizedCommand } from '@/lib/learning-session';
import type { Curriculum, ExamTurnStructured, StudyTurnStructured } from '@/lib/types';

export type LearningRequest = <T>(endpoint: 'create' | 'study' | 'exam', body: object, signal?: AbortSignal) => Promise<T>;

interface LearningDialogProps {
  curriculum: Curriculum;
  unitId: string;
  automatic?: string;
  request: LearningRequest;
  onChange: (curriculum: Curriculum) => void;
  onClose: () => void;
}

const field = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:text-sm';
const secondary = 'inline-flex min-h-10 items-center rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const handoffLabels = {
  refresh: 'Abre una sesión nueva para retomar desde el bloque exacto.',
  blind_exam: 'Paso listo para el examen ciego. Presenta el entregable en una sesión independiente.',
  continue: 'Puedes abrir el siguiente paso con sus fuentes y su estado preparados.',
  cumulative_audit: 'Toca un corte acumulativo. Resolverás dos casos que conecten lo aprendido.',
};

async function encodeAttachment(sourceId: string, file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < data.length; offset += 32768) {
    chunks.push(String.fromCharCode(...data.subarray(offset, offset + 32768)));
  }
  return { sourceId, fileName: file.name, base64Data: btoa(chunks.join('')) };
}

export function LearningDialog({ curriculum, unitId, automatic, request, onChange, onClose }: LearningDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const opened = useRef(false);
  const [files, setFiles] = useState<Record<string, File>>({});
  const [input, setInput] = useState('');
  const [cases, setCases] = useState<[string, string]>(['', '']);
  const [project, setProject] = useState(curriculum.projectContext);
  const [baseline, setBaseline] = useState('');
  const [intent, setIntent] = useState('');
  const [deliverable, setDeliverable] = useState(curriculum.learning?.deliverable ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { copy, result } = useCopyText();
  const session = curriculum.learning;
  const mode = session?.mode ?? 'study';
  const active = curriculum.units.find(item => item.id === curriculum.activeUnitId);
  const unit = mode === 'study' && !session?.history.length && unitId !== curriculum.activeUnitId && session?.handoff !== 'refresh'
    ? curriculum.units.find(item => item.id === unitId) ?? active
    : active;
  const targetId = unit?.id;
  const scoped = getUnitSources(targetId ?? curriculum.activeUnitId, curriculum.sources, curriculum.blocks);
  const availableFiles = filesForSession({ ...curriculum, activeUnitId: targetId ?? curriculum.activeUnitId }, mode);
  const handoff = handoffText(curriculum);
  const studyTurn = mode === 'study' || (mode === 'complete' && curriculum.lane === 'A') ? session?.studyTurn : undefined;
  const examTurn = session?.examTurn;
  const inExam = mode === 'exam' || mode === 'cumulative';
  const started = inExam ? Boolean(session?.history.length) : Boolean(studyTurn && !session?.handoff);

  const send = useCallback(async (action: 'start' | 'answer', command?: string) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const availableIds = new Set(availableFiles.map(source => source.id));
      const attachedPdfs = await Promise.all(Object.entries(files).filter(([id]) => availableIds.has(id)).map(([id, file]) => encodeAttachment(id, file)));
      if (controller.signal.aborted) return;
      const diagnostics = [baseline ? `Ya sé: ${baseline}` : '', intent ? `Quiero lograr: ${intent}` : ''].filter(Boolean).join('\n');
      const data = await request<{ curriculum: Curriculum }>(inExam ? 'exam' : 'study', inExam ? {
        action, curriculum, mode, deliverableText: deliverable, userAnswer: input, caseAnswers: mode === 'cumulative' && action === 'answer' ? cases : undefined, attachedPdfs,
      } : {
        action, curriculum, unitId: targetId, userInput: command ?? (action === 'start' ? diagnostics : input),
        projectContext: project.trim() === curriculum.projectContext ? undefined : project.trim(), attachedPdfs,
      }, controller.signal);
      if (controller.signal.aborted) return;
      onChange(data.curriculum);
      setInput('');
      setCases(['', '']);
      if (data.curriculum.learning?.handoff && data.curriculum.learning.handoff !== session?.handoff) setFiles({});
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'La sesión no pudo avanzar.');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }, [availableFiles, baseline, cases, curriculum, deliverable, files, inExam, input, intent, mode, onChange, project, request, session?.handoff, targetId]);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    if (opened.current) return;
    opened.current = true;
    if (automatic && mode === 'study') queueMicrotask(() => {
      if (dialog.current?.open) void send(automatic === 'start' || !started ? 'start' : 'answer', automatic === 'start' ? undefined : automatic);
    });
  }, [automatic, mode, send, started]);

  function close() {
    pending.current?.abort();
    onClose();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inExam && normalizedCommand(input) === 'mapa') {
      dialog.current?.close();
      return;
    }
    void send(started ? 'answer' : 'start');
  }

  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="learning-title" className="m-auto max-h-[calc(100%-1rem)] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/40 sm:max-h-[calc(100%-2rem)]">
      <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-indigo-700">{mode === 'exam' ? 'Examen ciego' : mode === 'cumulative' ? 'Corte acumulativo' : mode === 'complete' ? 'Recorrido cerrado' : 'Estudio guiado'}</p>
          <h2 id="learning-title" className="mt-1 wrap-anywhere text-xl font-bold">{mode === 'cumulative' ? curriculum.title : unit?.title ?? curriculum.title}</h2>
        </div>
        <form method="dialog"><button type="submit" aria-label="Cerrar sesión de aprendizaje" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><X aria-hidden="true" className="size-5" /></button></form>
      </div>
      <div className="space-y-5 p-4 sm:p-6">
        {session?.handoff && (
          <div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50 p-4">
            <p className="text-sm font-medium text-indigo-950">{handoffLabels[session.handoff]}</p>
            <button type="button" className={secondary} onClick={() => handoff && void copy(handoff)}>{result === 'copied' ? 'Traspaso copiado' : 'Copiar traspaso completo'}</button>
          </div>
        )}
        {studyTurn && <StudyContent turn={studyTurn} />}
        {examTurn && <ExamContent turn={examTurn} />}
        {mode !== 'complete' && (
          <form onSubmit={submit} className="space-y-4">
            {!inExam && !started && (
              <>
                {curriculum.epistemicBoundaryNote && <p className="text-sm leading-relaxed text-slate-600">{curriculum.epistemicBoundaryNote}</p>}
                {curriculum.lane !== 'A' && !session?.projectConfirmed && (
                  <details className="rounded-xl border border-slate-200 p-3">
                    <summary className="cursor-pointer text-sm font-semibold">Diagnóstico rápido</summary>
                    <label className="mt-3 block text-sm font-medium">¿Qué sabes ya del tema?<input className={`mt-1 ${field}`} value={baseline} onChange={event => setBaseline(event.target.value)} maxLength={1000} /></label>
                    <label className="mt-3 block text-sm font-medium">¿Qué te gustaría poder hacer?<input className={`mt-1 ${field}`} value={intent} onChange={event => setIntent(event.target.value)} maxLength={1000} /></label>
                  </details>
                )}
              </>
            )}
            {!inExam && curriculum.lane !== 'A' && !session?.projectConfirmed && unit?.id === curriculum.units[0]?.id && (
              <label className="block text-sm font-medium">Proyecto transversal<input className={`mt-1 ${field}`} value={project} onChange={event => setProject(event.target.value)} maxLength={2000} /></label>
            )}
            {mode === 'exam' && !started && (
              <label className="block text-sm font-medium">Entregable del paso
                <span className="mt-1 block font-normal text-slate-600">{unit?.deliverable}</span>
                <textarea required rows={4} maxLength={60000} className={`mt-2 ${field}`} value={deliverable} onChange={event => setDeliverable(event.target.value)} />
              </label>
            )}
            {(!started || availableFiles.length > 0) && (availableFiles.length || scoped.autoAi.length) > 0 && (
              <details className="rounded-xl border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-semibold">Fuentes de la sesión</summary>
                {!inExam && scoped.autoAi.length > 0 && (
                  <div className="mt-3 text-sm text-slate-700">
                    <p className="font-medium">Fuentes abiertas · verificación web</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5">{scoped.autoAi.map(source => <li key={source.id}>[{source.id}] {source.title}</li>)}</ul>
                  </div>
                )}
                {availableFiles.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm font-medium">Adjuntos opcionales para lectura literal</p>
                    {availableFiles.map(source => (
                      <label key={source.id} className="block text-sm text-slate-700">
                        <span className="block font-medium">[{source.id}] {source.title}</span>
                        {session?.files?.find(file => file.sourceId === source.id)?.read && <span className="block text-xs text-emerald-700">Consultado en el turno anterior</span>}
                        <input type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" disabled={busy} className="mt-1 block w-full min-w-0 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1.5 file:font-semibold" onChange={event => {
                          const file = event.target.files?.[0];
                          setFiles(previous => {
                            const updated = { ...previous };
                            if (file) updated[source.id] = file;
                            else delete updated[source.id];
                            return updated;
                          });
                        }} />
                      </label>
                    ))}
                  </div>
                )}
              </details>
            )}
            {started && mode === 'cumulative' ? [0, 1].map(index => (
              <label key={index} className="block text-sm font-medium">Respuesta al caso {index + 1}
                <textarea required rows={3} maxLength={12000} className={`mt-1 ${field}`} value={cases[index]} onChange={event => setCases(index === 0 ? [event.target.value, cases[1]] : [cases[0], event.target.value])} />
              </label>
            )) : started && (
              <label className="block text-sm font-medium">{inExam ? 'Respuestas a las pruebas' : 'Tu respuesta o pregunta'}
                <textarea required rows={3} maxLength={inExam ? 24000 : 12000} className={`mt-1 ${field}`} value={input} onChange={event => setInput(event.target.value)} />
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className={primary}>
                {busy && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                {busy ? 'Preparando el turno…' : started ? 'Enviar respuesta' : inExam ? 'Abrir examen' : session?.handoff ? 'Retomar en sesión nueva' : 'Empezar a estudiar'}
              </button>
              {started && !inExam && (
                <>
                  {([['simple', 'Más simple'], ['tecnico', 'Más técnico'], ['ejemplo', 'Otro ejemplo'], ['sigue', 'Sigue']] as const).map(([command, label]) => (
                    <button key={command} type="button" disabled={busy} className={secondary} onClick={() => void send('answer', command)}>{label}</button>
                  ))}
                  <button type="button" className={secondary} onClick={() => dialog.current?.close()}>Ver mapa</button>
                </>
              )}
            </div>
          </form>
        )}
        {mode === 'complete' && <button type="button" className={secondary} onClick={() => void copy(generateMasterMarkdown(curriculum))}>Copiar Archivo Maestro actualizado</button>}
        {result === 'error' && <p role="alert" className="text-sm text-red-700">No se pudo copiar. Comprueba el permiso del portapapeles.</p>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      </div>
    </dialog>
  );
}

function StudyContent({ turn }: { turn: StudyTurnStructured }) {
  return (
    <article aria-label="Turno de estudio" className="space-y-3 text-sm leading-relaxed text-slate-800 sm:text-base">
      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <p className="font-semibold">{turn.unitId} · {turn.blockId} ({turn.blockIndexInUnit} de {turn.totalBlocksInUnit}) · {turn.planeLabel}</p>
        <p className="mt-1">{turn.sourceAnchor} · {turn.sourceMode}</p>
        <p className="mt-1 text-slate-600">{turn.epistemicTag}</p>
      </div>
      {turn.zoomNotice && <p className="text-sm font-medium text-indigo-800">{turn.zoomNotice}</p>}
      {turn.assessment && <p className="text-sm text-slate-700">{turn.assessment}</p>}
      <p className="font-semibold">{turn.hook}</p>
      {turn.concreteExample && <p>{turn.concreteExample}</p>}
      {turn.coreParagraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      {turn.formalization && <p>{turn.formalization}</p>}
      {turn.attachmentEvidence?.excerpt && <blockquote className="border-l-2 border-indigo-200 pl-3 text-sm text-slate-700">{turn.attachmentEvidence.excerpt}</blockquote>}
      {turn.calculations?.map((proof, index) => <p key={index} className="wrap-anywhere text-sm text-indigo-800">{proof.expression} = {proof.result} ({proof.engine})</p>)}
      {turn.antiErrorVaccine && <p><strong>Error que conviene evitar.</strong> {turn.antiErrorVaccine}</p>}
      {turn.debtControl && <p className="text-sm text-slate-600">{turn.debtControl}</p>}
      {turn.sideNote && <aside className="border-l-2 border-slate-200 pl-3 text-sm"><strong>Nota al margen.</strong> {turn.sideNote}</aside>}
      {turn.microChallenge && <p className="rounded-xl bg-indigo-50 p-3 font-medium text-indigo-950">{turn.microChallenge}</p>}
      {turn.options && <ol className="list-decimal space-y-1 pl-5 text-sm">{turn.options.map((option, index) => <li key={index}>{option.replace(/^\s*\d+[.)]\s*/, '')}</li>)}</ol>}
      <CitationLinks citations={turn.citations} />
    </article>
  );
}

const rubricNames = { deliverableAudit: 'Entregable', feynmanPrecision: 'Precisión Feynman', unseenTransfer: 'Transferencia inédita', subtleFlawDetection: 'Fallo sutil' };
const diagnosisNames = { globalEliteMastery: 'Dominio equivalente a la élite', operationalOnly: 'Nivel operativo', flightHoursPending: 'Práctica pendiente' };

function ExamContent({ turn }: { turn: ExamTurnStructured }) {
  return (
    <article className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm leading-relaxed sm:text-base">
      {turn.verdict !== 'none' && <p role="status" className={`font-semibold ${turn.verdict === 'APROBADO' ? 'text-emerald-700' : 'text-amber-800'}`}>{turn.verdict}</p>}
      <div className="wrap-anywhere [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_ul]:list-disc [&_ul]:pl-5"><ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.content}</ReactMarkdown></div>
      {turn.rubricChecks && <dl className="text-sm">{Object.entries(turn.rubricChecks).map(([key, value]) => <div key={key} className="mt-2"><dt className="font-semibold">{rubricNames[key as keyof typeof rubricNames]}</dt><dd>{value}</dd></div>)}</dl>}
      {turn.cumulativeDiagnosis && <dl className="text-sm">{Object.entries(turn.cumulativeDiagnosis).map(([key, value]) => <div key={key} className="mt-2"><dt className="font-semibold">{diagnosisNames[key as keyof typeof diagnosisNames]}</dt><dd>{value}</dd></div>)}</dl>}
      <CitationLinks citations={turn.citations} />
    </article>
  );
}

function CitationLinks({ citations }: { citations?: StudyTurnStructured['citations'] }) {
  return citations?.length ? (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold text-slate-700">Citas de verificación</summary>
      <ul className="mt-1 list-disc space-y-1 pl-5">{citations.map(citation => <li key={citation.uri}><a className="wrap-anywhere text-indigo-700 underline" href={citation.uri} target="_blank" rel="noreferrer">{citation.title}</a></li>)}</ul>
    </details>
  ) : null;
}
