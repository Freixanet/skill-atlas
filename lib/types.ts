export type LaneType = 'A' | 'B' | 'C';

export type SourceKind = 'PDF_CERRADO' | 'AUTO_IA';

export type UnitStatus = 'pendiente' | 'en_curso' | 'validada';

export type DagAvailability = 'validada' | 'en_curso' | 'desbloqueada' | 'bloqueada';

export type PlaneNumber = 1 | 2 | 3 | 4;

export type EpistemicTag =
  | 'Consenso empírico'
  | 'Heurística de oficio'
  | 'Simplificación temporal'
  | 'Debate / Replicación cuestionada';

export type QuickCommand = 'simple' | 'tecnico' | 'ejemplo' | 'mapa' | 'examen' | 'sigue';

export type AppView = 'panel' | 'biblioteca';

export interface PrimarySource {
  id: string; // L01, L02...
  kind: SourceKind;
  authorYear: string;
  title: string;
  scopeNote: string; // Qué bloques respalda + nota crítica de replicación si aplica
  replicationWarning?: string;
  unitIds: string[]; // e.g. ['U1', 'U2']
  url?: string;
  isbn?: string;
  coverUrl?: string;
  evidenceUrl?: string;
}

export interface AtomicBlock {
  id: string; // B01, B02...
  title: string;
  competencies: string;
  sourceIds: string[]; // ['L01']
  axis: 'Académico' | 'Élite Profesional' | 'Frontera';
  unitId: string;
  completedPlanes: PlaneNumber[];
  isZoomInjected?: boolean;
  sourceAnchors?: { sourceId: string; section: string }[];
}

export interface CurriculumUnit {
  id: string; // U1, U2...
  title: string;
  summary: string;
  shortSummary?: string; // Concise 4-8 word label for map canvas cards
  blockIds: string[];
  prerequisites: string[]; // ['U1'] or []
  deliverable: string;
  status: UnitStatus;
  zoomCompleted?: boolean;
}

export interface ConceptualDebt {
  id: string;
  description: string;
  blockId: string;
  targetResolution: string;
  resolved: boolean;
}

export interface GroundingCitation {
  title: string;
  uri: string;
  canonicalUri?: string;
}

export interface CurriculumResearch {
  waves: {
    findings: { area: string; finding: string; evidenceUrl: string }[];
    citations: GroundingCitation[];
  }[];
  dimensions: { dimension: number; blockIds: string[]; reason?: string }[];
}

export interface CalculationEvidence {
  expression: string;
  result: number;
  engine: 'Python' | 'Python WASM' | 'JavaScript';
}

export interface StudyTurnStructured {
  assessment?: string;
  id: string;
  role: 'user' | 'assistant';
  unitId: string;
  blockId: string;
  blockIndexInUnit: number;
  totalBlocksInUnit: number;
  plane: PlaneNumber;
  planeLabel: string;
  sourceAnchor: string;
  sourceMode: 'PDF literal adjunto' | 'EPUB literal adjunto' | 'Verificación viva' | 'Síntesis sin PDF';
  epistemicTag: EpistemicTag;
  hook: string;
  coreParagraphs: string[];
  concreteExample?: string;
  formalization?: string;
  antiErrorVaccine?: string;
  debtControl?: string;
  sideNote?: string;
  microChallenge?: string;
  options?: string[];
  zoomNotice?: string;
  citations?: GroundingCitation[];
  calculations?: CalculationEvidence[];
  attachmentEvidence?: { sourceId: string; location: string; excerpt?: string };
  userText?: string;
  createdAtIso: string;
}

export interface ExamTurnStructured {
  id: string;
  role: 'user' | 'assistant';
  mode: 'exam' | 'cumulative';
  unitId: string;
  content: string;
  verdict: 'none' | 'APROBADO' | 'BLOQUEADO';
  rubricChecks?: {
    deliverableAudit: string;
    feynmanPrecision: string;
    unseenTransfer: string;
    subtleFlawDetection: string;
  };
  cumulativeDiagnosis?: {
    globalEliteMastery: string;
    operationalOnly: string;
    flightHoursPending: string;
  };
  citations?: GroundingCitation[];
  createdAtIso: string;
}

export interface AttachedPdfFile {
  sourceId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
  attachedAtIso: string;
}

export interface Curriculum {
  id: string;
  ownerId: string;
  title: string;
  lane: LaneType;
  level?: string; // e.g. 'Fundamentos', 'Intermedio', 'Avanzado'
  estimatedDuration?: string; // e.g. '12 semanas'
  academicAxis: string;
  eliteAxis: string;
  frontierAxis: string;
  projectContext: string;
  epistemicBoundaryNote: string;
  activeUnitId: string;
  activeBlockId: string;
  activePlane: PlaneNumber;
  turnCount: number;
  cumulativeAuditsCompleted: number;
  sources: PrimarySource[];
  blocks: AtomicBlock[];
  units: CurriculumUnit[];
  debts: ConceptualDebt[];
  loadedPdfIds: string[];
  verificationCitations?: GroundingCitation[];
  research?: CurriculumResearch;
  learning?: LearningSession;
  createdAtIso: string;
  updatedAtIso: string;
  isDemo?: boolean;
}

export type LearningHandoff = 'refresh' | 'blind_exam' | 'continue' | 'cumulative_audit';

export interface LearningSession {
  mode: 'study' | 'exam' | 'cumulative' | 'complete';
  handoff?: LearningHandoff;
  history: { role: 'user' | 'assistant'; text: string }[];
  studyTurn?: StudyTurnStructured;
  examTurn?: ExamTurnStructured;
  deliverable?: string;
  projectConfirmed?: boolean;
  files?: { sourceId: string; fileName: string; read: boolean }[];
  examRound?: number;
}

export interface DagNodeLayout {
  unit: CurriculumUnit;
  column: number;
  row: number;
  availability: DagAvailability;
  closedPdfCount: number;
  autoAiCount: number;
  completedBlockCount: number;
  totalBlockCount: number;
}

export interface DagEdge {
  from: string;
  to: string;
  satisfied: boolean;
}

export interface DagGraphResult {
  nodes: DagNodeLayout[];
  edges: DagEdge[];
  maxColumns: number;
  maxRows: number;
  hasCycle: boolean;
  validatedCount: number;
  nextCumulativeGateAt: number;
  cumulativeAuditDue: boolean;
}
