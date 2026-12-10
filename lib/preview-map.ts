import type { Curriculum, PrimarySource } from './types';

const rules = 'https://www.pokertda.com/view-poker-tda-rules/';
const course = 'https://ocw.mit.edu/courses/15-s50-how-to-win-at-texas-holdem-poker-january-iap-2016/pages/syllabus/';
const sources: PrimarySource[] = [
  { id: 'L01', kind: 'AUTO_IA', title: 'Reglas oficiales de torneos de póker', authorYear: 'Poker Tournament Directors Association (2026)', url: rules, scopeNote: 'Reglas de apuestas y de cómo se decide el ganador en un torneo.', unitIds: ['U1', 'U2'] },
  { id: 'L02', kind: 'AUTO_IA', title: 'How to Win at Texas Hold’em Poker', authorYear: 'MIT OpenCourseWare (2016)', url: course, scopeNote: 'Programa del curso 15.S50 y sus materiales sobre estrategia y probabilidad.', unitIds: ['U3'] },
];
const steps = [
  { title: 'Cómo se juega una mano', summary: 'Sigue una mano desde el reparto hasta que alguien gana el bote.', deliverable: 'Describe una mano de ejemplo desde el reparto hasta el final.', topics: [
    ['Tus cartas y las cartas de la mesa', 'Distingue las dos cartas de cada jugador de las cartas que todos pueden usar.', 'Reglas 2 y 12'],
    ['Cómo se decide quién gana', 'Identifica cuándo gana la última persona que sigue jugando y cuándo hay que comparar las manos.', 'Reglas 12 y 17'],
  ] },
  { title: 'Qué puedes hacer en tu turno', summary: 'Distingue pasar, apostar, igualar, subir y retirarte.', deliverable: 'Elige una acción válida cuando la mesa viene sin apuesta y cuando alguien ya ha apostado.', topics: [
    ['Pasar, apostar o igualar', 'Decide qué acciones están disponibles según haya o no una apuesta antes de ti.', 'Reglas 3 y 43'],
    ['Subir o retirarte', 'Comprueba qué cuenta como subida y qué ocurre si abandonas la mano.', 'Reglas 3 y 43'],
  ] },
  { title: 'Cuándo merece la pena igualar', summary: 'Compara el coste de igualar con la probabilidad de ganar el bote.', deliverable: 'Justifica una decisión con el tamaño del bote y el coste de igualar.', topics: [
    ['Probabilidad y tamaño del bote', 'Sobre un ejemplo sin dinero real, identifica qué datos necesitas antes de decidir.', 'Programa 15.S50 · probabilidad y estrategia'],
  ] },
];
export const PREVIEW_MAP: Curriculum = {
  id: 'preview-poker', ownerId: 'local-user', title: 'Póker Texas Hold’em desde cero', lane: 'B', level: 'Fundamentos',
  estimatedDuration: '15–30 minutos', academicAxis: 'MIT OpenCourseWare 15.S50', eliteAxis: 'Poker Tournament Directors Association',
  frontierAxis: '', projectContext: 'Una mano de práctica sin dinero real.',
  epistemicBoundaryNote: 'Las reglas del torneo y los consejos de estrategia tienen alcances distintos.',
  activeUnitId: 'U1', activeBlockId: 'B01', activePlane: 1, turnCount: 0, cumulativeAuditsCompleted: 0,
  blocks: steps.flatMap((step, index) => step.topics.map(([title, competencies, section], topic) => ({
    id: 'B0' + (index * 2 + topic + 1), title, competencies, unitId: 'U' + (index + 1), axis: 'Académico',
    sourceIds: [index === 2 ? 'L02' : 'L01'], sourceAnchors: [{ sourceId: index === 2 ? 'L02' : 'L01', section }], completedPlanes: [],
  }))),
  units: steps.map((step, index) => ({
    id: 'U' + (index + 1), title: step.title, summary: step.summary, deliverable: step.deliverable,
    blockIds: step.topics.map((_, topic) => 'B0' + (index * 2 + topic + 1)),
    prerequisites: index ? ['U' + index] : [], status: 'pendiente',
  })),
  sources, debts: [], loadedPdfIds: [], isDemo: true,
  createdAtIso: '2026-12-09T00:00:00Z', updatedAtIso: '2026-12-09T00:00:00Z',
};
