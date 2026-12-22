import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { FAVICON_EMBLEM_URL } from '../data/seedData.ts';
import type { EpisodeItem, MediaItem, MediaKind } from '../types/pkall.ts';
import { DEFAULT_REEL_EDITS } from '../utils/reelEditor.ts';
import { OperationType, auth, db, handleFirestoreError } from './firebase.ts';

export interface FirestoreUploadDoc {
  id: string;
  ownerId: string;
  creatorName: string;
  kind: MediaKind;
  title: string;
  category: string;
  year: string;
  description: string;
  thumbnailUrl: string;
  mediaUrl: string;
  downloadUrl: string;
  qualityBadge: string;
  duration: string;
  videoType: 'Filme gusa' | 'Serie gusa';
  artistName: string;
  albumName: string;
  translatorName: string;
  movieAddress: string;
  visibility: 'public' | 'friends';
  reelFilter: string;
  reelSpeed: number;
  reelOverlayText: string;
  reelSoundTitle: string;
  reelMirrored: boolean;
  reelRotationDeg: number;
  reelTrimStart: number;
  reelTrimEnd: number;
  reelAllowComments: boolean;
  reelAllowReposts: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function sanitizeFirestoreUrl(raw: string | undefined, maxLen = 2000): string {
  const value = (raw || '').trim();
  if (!value) return '';
  // Never store large base64 data URIs inside Firestore documents
  if (value.startsWith('data:')) return '';
  if (value.startsWith('blob:')) return '';
  if (
    value.startsWith('https://') ||
    value.startsWith('http://') ||
    value.startsWith('/src/assets/') ||
    value.startsWith('/favicon')
  ) {
    return value.slice(0, maxLen);
  }
  return '';
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128);
  return VALID_ID_RE.test(cleaned) ? cleaned : `upload-${Date.now()}`;
}

export function isFirebaseSignedIn(): boolean {
  return Boolean(auth.currentUser?.uid && auth.currentUser?.emailVerified);
}

export function getFirebaseUid(): string | null {
  return auth.currentUser?.uid || null;
}

export function firestoreDocToMediaItem(
  data: FirestoreUploadDoc,
  episodes?: EpisodeItem[]
): MediaItem {
  const createdMs =
    data.createdAt && typeof data.createdAt.toMillis === 'function'
      ? data.createdAt.toMillis()
      : Date.now();
  return {
    id: data.id,
    kind: data.kind,
    title: data.title,
    subtitle: data.artistName
      ? `${data.artistName}${data.albumName ? ` · ${data.albumName}` : ''}`
      : `${data.category} · ${data.year}`,
    category: data.category,
    year: data.year,
    description: data.description,
    thumbnailUrl: data.thumbnailUrl || FAVICON_EMBLEM_URL,
    mediaUrl: data.mediaUrl || '',
    downloadUrl: '',
    movieAddress: data.movieAddress || '',
    qualityBadge: data.qualityBadge || 'HD',
    videoType: data.videoType,
    episodes: episodes && episodes.length > 0 ? episodes : undefined,
    duration: data.duration || '02:30',
    artistName: data.artistName || undefined,
    albumName: data.albumName || undefined,
    translatorName: data.translatorName || undefined,
    translatorAvatar: FAVICON_EMBLEM_URL,
    creatorId: data.ownerId,
    creatorName: data.creatorName,
    creatorAvatar: FAVICON_EMBLEM_URL,
    likes: 1,
    likedBy: [],
    reposts: 0,
    saves: 0,
    followers: [],
    comments: [],
    reelEdits:
      data.kind === 'reel'
        ? {
            ...DEFAULT_REEL_EDITS,
            filter: (data.reelFilter as typeof DEFAULT_REEL_EDITS.filter) || 'none',
            speed: ([0.5, 1, 1.5, 2].includes(data.reelSpeed)
              ? data.reelSpeed
              : 1) as typeof DEFAULT_REEL_EDITS.speed,
            overlayText: data.reelOverlayText || '',
            soundTitle: data.reelSoundTitle || 'Original Sound',
            mirrored: Boolean(data.reelMirrored),
            rotationDeg: ([0, 90, 180, 270].includes(data.reelRotationDeg)
              ? data.reelRotationDeg
              : 0) as typeof DEFAULT_REEL_EDITS.rotationDeg,
            trimStart: Number(data.reelTrimStart || 0),
            trimEnd: Number(data.reelTrimEnd || 30),
            privacy: data.visibility,
            allowComments: Boolean(data.reelAllowComments),
            allowReposts: Boolean(data.reelAllowReposts),
          }
        : undefined,
    createdAt: createdMs,
  };
}

export async function saveUploadToFirestore(item: MediaItem): Promise<{
  saved: boolean;
  id: string;
  strippedInlineMedia: boolean;
}> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    return { saved: false, id: item.id, strippedInlineMedia: false };
  }
  const uploadId = sanitizeId(item.id);
  const safeMediaUrl = sanitizeFirestoreUrl(item.mediaUrl);
  const safeThumbUrl = sanitizeFirestoreUrl(item.thumbnailUrl) || FAVICON_EMBLEM_URL;
  const safeDownloadUrl = sanitizeFirestoreUrl(item.downloadUrl) || safeMediaUrl;
  const strippedInlineMedia =
    Boolean(item.mediaUrl?.startsWith('data:')) ||
    Boolean(item.thumbnailUrl?.startsWith('data:'));

  const edits = item.reelEdits;
  const cleanYear = /^[0-9]{4}$/.test(item.year || '') ? item.year : '2026';
  const payload = {
    id: uploadId,
    ownerId: uid,
    creatorName: (item.creatorName || auth.currentUser?.displayName || 'PK Member')
      .trim()
      .slice(0, 64),
    kind: item.kind,
    title: (item.title || 'Untitled Upload').trim().slice(0, 140),
    category: (item.category || 'Featured').trim().slice(0, 64),
    year: cleanYear,
    description: (item.description || '').trim().slice(0, 1000),
    thumbnailUrl: safeThumbUrl,
    mediaUrl: safeMediaUrl,
    downloadUrl: safeDownloadUrl,
    qualityBadge: (item.qualityBadge || 'HD').trim().slice(0, 32),
    duration: (item.duration || '02:30').trim().slice(0, 16),
    videoType: item.videoType === 'Serie gusa' ? 'Serie gusa' : 'Filme gusa',
    artistName: (item.artistName || '').trim().slice(0, 80),
    albumName: (item.albumName || '').trim().slice(0, 80),
    translatorName: (item.translatorName || '').trim().slice(0, 80),
    movieAddress: (item.movieAddress || '').trim().slice(0, 500),
    visibility: edits?.privacy === 'friends' ? 'friends' : 'public',
    reelFilter: (edits?.filter || 'none').slice(0, 32),
    reelSpeed: Math.max(0.25, Math.min(4, Number(edits?.speed || 1))),
    reelOverlayText: (edits?.overlayText || '').trim().slice(0, 100),
    reelSoundTitle: (edits?.soundTitle || 'Original Sound').trim().slice(0, 100),
    reelMirrored: Boolean(edits?.mirrored),
    reelRotationDeg: Math.max(0, Math.min(270, Number(edits?.rotationDeg || 0))),
    reelTrimStart: Math.max(0, Math.min(36000, Number(edits?.trimStart || 0))),
    reelTrimEnd: Math.max(0, Math.min(36000, Number(edits?.trimEnd || 30))),
    reelAllowComments: edits ? Boolean(edits.allowComments) : true,
    reelAllowReposts: edits ? Boolean(edits.allowReposts) : true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `uploads/${uploadId}`;
  try {
    await setDoc(doc(db, 'uploads', uploadId), payload);
    return { saved: true, id: uploadId, strippedInlineMedia };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUploadInFirestore(
  uploadId: string,
  updates: {
    title?: string;
    category?: string;
    description?: string;
    thumbnailUrl?: string;
    mediaUrl?: string;
    downloadUrl?: string;
    qualityBadge?: string;
    visibility?: 'public' | 'friends';
    videoType?: 'Filme gusa' | 'Serie gusa';
    artistName?: string;
    albumName?: string;
    translatorName?: string;
    movieAddress?: string;
  }
): Promise<void> {
  const cleanId = sanitizeId(uploadId);
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.title === 'string' && updates.title.trim()) {
    patch.title = updates.title.trim().slice(0, 140);
  }
  if (typeof updates.category === 'string' && updates.category.trim()) {
    patch.category = updates.category.trim().slice(0, 64);
  }
  if (typeof updates.description === 'string') {
    patch.description = updates.description.trim().slice(0, 1000);
  }
  if (typeof updates.thumbnailUrl === 'string') {
    const safe = sanitizeFirestoreUrl(updates.thumbnailUrl);
    if (safe) patch.thumbnailUrl = safe;
  }
  if (typeof updates.mediaUrl === 'string') {
    patch.mediaUrl = sanitizeFirestoreUrl(updates.mediaUrl);
  }
  if (typeof updates.downloadUrl === 'string') {
    patch.downloadUrl = sanitizeFirestoreUrl(updates.downloadUrl);
  }
  if (typeof updates.qualityBadge === 'string') {
    patch.qualityBadge = updates.qualityBadge.trim().slice(0, 32);
  }
  if (updates.visibility === 'public' || updates.visibility === 'friends') {
    patch.visibility = updates.visibility;
  }
  if (updates.videoType === 'Filme gusa' || updates.videoType === 'Serie gusa') {
    patch.videoType = updates.videoType;
  }
  if (typeof updates.artistName === 'string') {
    patch.artistName = updates.artistName.trim().slice(0, 80);
  }
  if (typeof updates.albumName === 'string') {
    patch.albumName = updates.albumName.trim().slice(0, 80);
  }
  if (typeof updates.translatorName === 'string') {
    patch.translatorName = updates.translatorName.trim().slice(0, 80);
  }
  if (typeof updates.movieAddress === 'string') {
    patch.movieAddress = updates.movieAddress.trim().slice(0, 500);
  }

  const path = `uploads/${cleanId}`;
  try {
    await updateDoc(doc(db, 'uploads', cleanId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUploadFromFirestore(uploadId: string): Promise<void> {
  const cleanId = sanitizeId(uploadId);
  const path = `uploads/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'uploads', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchMyFirestoreUploads(): Promise<MediaItem[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const path = 'uploads';
  try {
    const q = query(
      collection(db, 'uploads'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => firestoreDocToMediaItem(d.data() as FirestoreUploadDoc));
  } catch (error) {
    // Fallback without orderBy in case composite index isn't created yet
    try {
      const qFallback = query(
        collection(db, 'uploads'),
        where('ownerId', '==', uid),
        limit(50)
      );
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => firestoreDocToMediaItem(d.data() as FirestoreUploadDoc))
        .sort((a, b) => b.createdAt - a.createdAt);
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
  }
}

export async function fetchPublicFirestoreUploads(): Promise<MediaItem[]> {
  if (!auth.currentUser?.uid) return [];
  const path = 'uploads';
  try {
    const q = query(
      collection(db, 'uploads'),
      where('visibility', '==', 'public'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => firestoreDocToMediaItem(d.data() as FirestoreUploadDoc))
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addEpisodeToFirestore(
  uploadId: string,
  episode: EpisodeItem
): Promise<boolean> {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  const cleanUploadId = sanitizeId(uploadId);
  const cleanEpId = sanitizeId(episode.id);
  const path = `uploads/${cleanUploadId}/episodes/${cleanEpId}`;
  try {
    await setDoc(doc(db, 'uploads', cleanUploadId, 'episodes', cleanEpId), {
      id: cleanEpId,
      uploadId: cleanUploadId,
      ownerId: uid,
      label: (episode.label || 'S1 EP1').trim().slice(0, 32),
      title: (episode.title || episode.label || 'Episode').trim().slice(0, 140),
      quality: (episode.quality || 'HD').trim().slice(0, 24),
      mediaUrl: sanitizeFirestoreUrl(episode.mediaUrl),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchEpisodesFromFirestore(
  uploadId: string
): Promise<EpisodeItem[]> {
  if (!auth.currentUser?.uid) return [];
  const cleanUploadId = sanitizeId(uploadId);
  const path = `uploads/${cleanUploadId}/episodes`;
  try {
    const q = query(
      collection(db, 'uploads', cleanUploadId, 'episodes'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as {
        id: string;
        label: string;
        title?: string;
        mediaUrl?: string;
        quality?: string;
        createdAt?: Timestamp | null;
      };
      return {
        id: data.id,
        label: data.label,
        title: data.title,
        mediaUrl: data.mediaUrl,
        quality: data.quality,
        createdAt:
          data.createdAt && typeof data.createdAt.toMillis === 'function'
            ? data.createdAt.toMillis()
            : Date.now(),
      };
    });
  } catch {
    return [];
  }
}
