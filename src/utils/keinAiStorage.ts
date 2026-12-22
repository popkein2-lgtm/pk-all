export const KEIN_AI_FREE_STORAGE_LIMIT_BYTES = 20 * 1024 * 1024; // 20 MB free starter storage
export const KEIN_AI_PREMIUM_STORAGE_LIMIT_BYTES = 200 * 1024 * 1024; // 200 MB Premium vault
export const KEIN_AI_STORAGE_LIMIT_BYTES = KEIN_AI_PREMIUM_STORAGE_LIMIT_BYTES;

export function getKeinStorageLimitBytes(isPremium: boolean): number {
  return isPremium ? KEIN_AI_PREMIUM_STORAGE_LIMIT_BYTES : KEIN_AI_FREE_STORAGE_LIMIT_BYTES;
}

export type KeinLibraryKind = 'image' | 'pdf' | 'edited_image';

export interface KeinLibraryRecord {
  id: string;
  userId: string;
  name: string;
  kind: KeinLibraryKind;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  presetLabel?: string;
  createdAt: number;
}

export interface KeinStoredMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachmentName?: string;
  attachmentKind?: 'image' | 'pdf';
  attachmentPreviewUrl?: string;
  createdAt: number;
}

export interface KeinConversationRecord {
  id: string;
  userId: string;
  title: string;
  messages: KeinStoredMessage[];
  sizeBytes: number;
  updatedAt: number;
}

export interface KeinStorageUsage {
  usedBytes: number;
  limitBytes: number;
  percent: number;
  libraryBytes: number;
  historyBytes: number;
  itemCount: number;
  chatCount: number;
}

const DB_NAME = 'pkall-kein-ai-vault-v1';
const DB_VERSION = 1;
const STORE_LIBRARY = 'library';
const STORE_CHATS = 'chats';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error || new Error('Unable to open Kein AI storage.'));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        const lib = db.createObjectStore(STORE_LIBRARY, { keyPath: 'id' });
        lib.createIndex('by_user', 'userId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CHATS)) {
        const chats = db.createObjectStore(STORE_CHATS, { keyPath: 'id' });
        chats.createIndex('by_user', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

function estimateJsonBytes(value: unknown): number {
  try {
    return new Blob([JSON.stringify(value)]).size;
  } catch {
    return JSON.stringify(value).length;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function listLibraryItems(userId: string): Promise<KeinLibraryRecord[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LIBRARY, 'readonly');
    const idx = tx.objectStore(STORE_LIBRARY).index('by_user');
    const req = idx.getAll(userId);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const items = (req.result as KeinLibraryRecord[]) || [];
      items.sort((a, b) => b.createdAt - a.createdAt);
      resolve(items);
    };
  });
}

export async function listConversations(userId: string): Promise<KeinConversationRecord[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CHATS, 'readonly');
    const idx = tx.objectStore(STORE_CHATS).index('by_user');
    const req = idx.getAll(userId);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const chats = (req.result as KeinConversationRecord[]) || [];
      chats.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(chats);
    };
  });
}

export async function getUserStorageUsage(
  userId: string,
  limitBytes: number = KEIN_AI_FREE_STORAGE_LIMIT_BYTES
): Promise<KeinStorageUsage> {
  const [library, chats] = await Promise.all([
    listLibraryItems(userId),
    listConversations(userId),
  ]);
  const libraryBytes = library.reduce((sum, it) => sum + (it.sizeBytes || it.blob?.size || 0), 0);
  const historyBytes = chats.reduce((sum, ch) => sum + (ch.sizeBytes || 0), 0);
  const usedBytes = libraryBytes + historyBytes;
  return {
    usedBytes,
    limitBytes,
    percent: Math.min(100, (usedBytes / limitBytes) * 100),
    libraryBytes,
    historyBytes,
    itemCount: library.length,
    chatCount: chats.length,
  };
}

export async function saveLibraryItem(input: {
  userId: string;
  name: string;
  kind: KeinLibraryKind;
  mimeType: string;
  blob: Blob;
  presetLabel?: string;
  isPremium?: boolean;
  limitBytes?: number;
}): Promise<KeinLibraryRecord> {
  const limitBytes = input.limitBytes ?? getKeinStorageLimitBytes(Boolean(input.isPremium));
  const usage = await getUserStorageUsage(input.userId, limitBytes);
  const sizeBytes = input.blob.size;
  if (usage.usedBytes + sizeBytes > limitBytes) {
    const limitLabel = formatBytes(limitBytes);
    if (!input.isPremium && limitBytes <= KEIN_AI_FREE_STORAGE_LIMIT_BYTES) {
      throw new Error(
        `Free storage limit reached (${formatBytes(usage.usedBytes)} / ${limitLabel}). Upgrade to Premium to unlock 200 MB storage & remove watermarks.`
      );
    }
    throw new Error(
      `Storage limit reached (${formatBytes(usage.usedBytes)} / ${limitLabel}). Delete old files in Library to free space.`
    );
  }
  const record: KeinLibraryRecord = {
    id: `lib-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    name: input.name.trim() || 'Untitled File',
    kind: input.kind,
    mimeType: input.mimeType || input.blob.type || 'application/octet-stream',
    sizeBytes,
    blob: input.blob,
    presetLabel: input.presetLabel,
    createdAt: Date.now(),
  };
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LIBRARY, 'readwrite');
    tx.objectStore(STORE_LIBRARY).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Unable to save file to Library.'));
  });
  return record;
}

export async function deleteLibraryItem(id: string): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LIBRARY, 'readwrite');
    tx.objectStore(STORE_LIBRARY).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveConversation(input: {
  id: string;
  userId: string;
  title: string;
  messages: KeinStoredMessage[];
}): Promise<KeinConversationRecord> {
  const compactMessages = input.messages.map((m) => ({
    ...m,
    // Keep lightweight thumbnail refs only; full binaries live in Library store
    attachmentPreviewUrl:
      m.attachmentPreviewUrl && m.attachmentPreviewUrl.length > 60_000
        ? undefined
        : m.attachmentPreviewUrl,
  }));
  const sizeBytes = estimateJsonBytes(compactMessages);
  const record: KeinConversationRecord = {
    id: input.id,
    userId: input.userId,
    title: input.title.trim().slice(0, 64) || 'New Conversation',
    messages: compactMessages,
    sizeBytes,
    updatedAt: Date.now(),
  };
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    tx.objectStore(STORE_CHATS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return record;
}

export async function deleteConversation(id: string): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    tx.objectStore(STORE_CHATS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearUserHistory(userId: string): Promise<void> {
  const chats = await listConversations(userId);
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CHATS, 'readwrite');
    const store = tx.objectStore(STORE_CHATS);
    chats.forEach((c) => store.delete(c.id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
