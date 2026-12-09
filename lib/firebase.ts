'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  query,
  where,
  limit,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  orderBy,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { clampCurriculumPayload } from './curriculum-engine';
import type { Curriculum } from './types';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logOut() {
  return signOut(auth);
}

function timestampToIso(ts: unknown): string {
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().toISOString();
  }
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

export async function loadUserCurricula(uid: string): Promise<Curriculum[]> {
  const path = 'curricula';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Sin título'),
        lane: (data.lane ?? 'C') as Curriculum['lane'],
        academicAxis: String(data.academicAxis ?? ''),
        eliteAxis: String(data.eliteAxis ?? ''),
        frontierAxis: String(data.frontierAxis ?? ''),
        projectContext: String(data.projectContext ?? ''),
        epistemicBoundaryNote: String(data.epistemicBoundaryNote ?? ''),
        activeUnitId: String(data.activeUnitId ?? 'U1'),
        activeBlockId: String(data.activeBlockId ?? 'B01'),
        activePlane: (Number(data.activePlane ?? 1) as Curriculum['activePlane']),
        turnCount: Number(data.turnCount ?? 0),
        cumulativeAuditsCompleted: Number(data.cumulativeAuditsCompleted ?? 0),
        sources: Array.isArray(data.sources) ? data.sources : [],
        blocks: Array.isArray(data.blocks) ? data.blocks : [],
        units: Array.isArray(data.units) ? data.units : [],
        debts: Array.isArray(data.debts) ? data.debts : [],
        loadedPdfIds: Array.isArray(data.loadedPdfIds) ? data.loadedPdfIds : [],
        createdAtIso: timestampToIso(data.createdAt),
        updatedAtIso: timestampToIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCurriculumDoc(curriculum: Curriculum, uid: string): Promise<void> {
  const safeId = curriculum.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `curricula/${safeId}`;
  const clamped = clampCurriculumPayload(curriculum, uid);
  try {
    await setDoc(doc(db, 'curricula', safeId), {
      ...clamped,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCurriculumProgressDoc(
  curriculum: Curriculum,
  uid: string,
  includeZoomFields = false
): Promise<void> {
  const safeId = curriculum.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `curricula/${safeId}`;
  const clamped = clampCurriculumPayload(curriculum, uid);
  try {
    if (includeZoomFields) {
      await updateDoc(doc(db, 'curricula', safeId), {
        sources: clamped.sources,
        blocks: clamped.blocks,
        units: clamped.units,
        debts: clamped.debts,
        epistemicBoundaryNote: clamped.epistemicBoundaryNote,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'curricula', safeId), {
        activeUnitId: clamped.activeUnitId,
        activeBlockId: clamped.activeBlockId,
        activePlane: clamped.activePlane,
        turnCount: clamped.turnCount,
        cumulativeAuditsCompleted: clamped.cumulativeAuditsCompleted,
        units: clamped.units,
        blocks: clamped.blocks,
        debts: clamped.debts,
        loadedPdfIds: clamped.loadedPdfIds,
        projectContext: clamped.projectContext,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCurriculumDoc(curriculumId: string): Promise<void> {
  const safeId = curriculumId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `curricula/${safeId}`;
  try {
    await deleteDoc(doc(db, 'curricula', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function appendSessionTurnDoc(params: {
  curriculumId: string;
  turnId: string;
  uid: string;
  mode: 'study' | 'exam' | 'cumulative';
  role: 'user' | 'assistant';
  unitId: string;
  blockId: string;
  plane: number;
  content: string;
  epistemicTag: string;
  sourceAnchor: string;
  verdict: 'none' | 'APROBADO' | 'BLOQUEADO';
}): Promise<void> {
  const safeCurrId = params.curriculumId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const safeTurnId = params.turnId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const path = `curricula/${safeCurrId}/turns/${safeTurnId}`;
  try {
    await setDoc(doc(db, 'curricula', safeCurrId, 'turns', safeTurnId), {
      ownerId: params.uid,
      curriculumId: safeCurrId,
      mode: params.mode,
      role: params.role,
      unitId: params.unitId.slice(0, 32),
      blockId: params.blockId.slice(0, 32),
      plane: Math.min(4, Math.max(1, Math.round(params.plane))),
      content: params.content.slice(0, 16000) || '(vacío)',
      epistemicTag: params.epistemicTag.slice(0, 120),
      sourceAnchor: params.sourceAnchor.slice(0, 400),
      verdict: params.verdict,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
