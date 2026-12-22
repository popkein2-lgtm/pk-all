import { useCallback, useEffect, useState } from 'react';
import {
  ArrowsClockwise,
  CheckCircle,
  Database,
  DownloadSimple,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';

interface DbTableMeta {
  name: string;
  label: string;
  description: string;
  count: number;
}

interface QpkDatabaseTabProps {
  qpkToken: string;
  firestoreDbId?: string;
  onSyncNow?: () => Promise<void>;
}

async function dbFetch<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function summarizeRow(row: Record<string, unknown>): {
  id: string;
  primary: string;
  secondary: string;
} {
  const id = String(row.id ?? row.name ?? '—');
  const primary = String(
    row.title ??
      row.username ??
      row.name ??
      row.label ??
      row.code ??
      row.text ??
      row.transactionRef ??
      row.systemTheme ??
      id
  ).slice(0, 80);
  const secondaryParts: string[] = [];
  if (row.targetUrl) secondaryParts.push(String(row.targetUrl));
  if (typeof row.clicks === 'number') secondaryParts.push(`${row.clicks} clicks`);
  if (row.kind) secondaryParts.push(String(row.kind));
  if (row.category) secondaryParts.push(String(row.category));
  if (row.translatorName) secondaryParts.push(String(row.translatorName));
  if (row.year) secondaryParts.push(String(row.year));
  if (row.countryName) secondaryParts.push(String(row.countryName));
  if (row.email) secondaryParts.push(String(row.email));
  if (row.verificationStatus) secondaryParts.push(String(row.verificationStatus));
  if (row.status) secondaryParts.push(String(row.status));
  if (row.url) secondaryParts.push(String(row.url));
  if (row.avatarUrl && !row.username) secondaryParts.push('Portrait URL set');
  if (row.generalSyncMinutes) {
    secondaryParts.push(`General: ${String(row.generalSyncMinutes)} min`);
  }
  if (row.agasobanuyeSyncHours) {
    secondaryParts.push(`Agasobanuye: ${String(row.agasobanuyeSyncHours)} h`);
  }
  return {
    id,
    primary,
    secondary: secondaryParts.join(' · ') || `Record ID: ${id}`,
  };
}

export function QpkDatabaseTab({ qpkToken, firestoreDbId, onSyncNow }: QpkDatabaseTabProps) {
  const [tables, setTables] = useState<DbTableMeta[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>('media');
  const [syncingDb, setSyncingDb] = useState(false);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Row editor modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('edit');
  const [editorRowId, setEditorRowId] = useState<string>('');
  const [editorJson, setEditorJson] = useState('');
  const [savingRow, setSavingRow] = useState(false);

  const loadTables = useCallback(async () => {
    try {
      const res = await dbFetch<{ tables: DbTableMeta[] }>('/api/qpk/db/tables', qpkToken);
      setTables(res.tables || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load database tables.');
    }
  }, [qpkToken]);

  const loadRows = useCallback(
    async (tableName: string, query: string) => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ limit: '100', offset: '0' });
        if (query.trim()) params.set('q', query.trim());
        const res = await dbFetch<{
          table: string;
          total: number;
          rows: Array<Record<string, unknown>>;
        }>(`/api/qpk/db/${encodeURIComponent(tableName)}?${params.toString()}`, qpkToken);
        setRows(res.rows || []);
        setTotal(res.total || 0);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load table rows.');
      } finally {
        setLoading(false);
      }
    },
    [qpkToken]
  );

  useEffect(() => {
    void loadTables();
  }, [loadTables]);

  useEffect(() => {
    void loadRows(selectedTable, search);
  }, [selectedTable, loadRows, search]);

  const activeMeta = tables.find((t) => t.name === selectedTable);

  const openCreateModal = () => {
    setEditorMode('create');
    setEditorRowId('');
    const starter: Record<string, unknown> =
      selectedTable === 'media'
        ? {
            kind: 'agasobanuye',
            title: '',
            category: 'Action',
            year: String(new Date().getFullYear()),
            translatorName: 'Rocky Kimomo',
            description: '',
            mediaUrl: '',
            thumbnailUrl: '',
            downloadUrl: '',
            qualityBadge: 'HD',
            featured: true,
            trending: true,
            popular: true,
          }
        : selectedTable === 'translatorAvatars'
          ? { name: 'Rocky Kimomo', avatarUrl: 'https://' }
          : selectedTable === 'catalogSyncFeeds'
            ? { label: 'New Feed', kind: 'agasobanuye', url: 'https://', enabled: true }
            : selectedTable === 'appSettings'
              ? {
                  systemTheme: 'cyberpunk-green',
                  generalSyncMinutes: 20,
                  agasobanuyeSyncHours: 3,
                  permanentCatalog: true,
                  watermarkEnabled: true,
                }
              : selectedTable === 'shortLinks'
                ? {
                    code: '',
                    targetUrl: '/?watch=',
                    title: '',
                  }
                : {};
    setEditorJson(JSON.stringify(starter, null, 2));
    setEditorOpen(true);
  };

  const openEditModal = (row: Record<string, unknown>) => {
    setEditorMode('edit');
    setEditorRowId(String(row.id ?? row.name ?? ''));
    setEditorJson(JSON.stringify(row, null, 2));
    setEditorOpen(true);
  };

  const handleSaveRow = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRow(true);
    setError('');
    setNotice('');
    try {
      const parsed = JSON.parse(editorJson) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON must be an object.');
      }
      if (editorMode === 'create') {
        await dbFetch(`/api/qpk/db/${encodeURIComponent(selectedTable)}`, qpkToken, {
          method: 'POST',
          body: JSON.stringify(parsed),
        });
        setNotice(`Created new record in ${selectedTable}.`);
      } else {
        await dbFetch(
          `/api/qpk/db/${encodeURIComponent(selectedTable)}/${encodeURIComponent(editorRowId)}`,
          qpkToken,
          {
            method: 'PUT',
            body: JSON.stringify(parsed),
          }
        );
        setNotice(`Updated record ${editorRowId} in ${selectedTable}.`);
      }
      setEditorOpen(false);
      await Promise.all([loadTables(), loadRows(selectedTable, search)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save record.');
    } finally {
      setSavingRow(false);
    }
  };

  const handleDeleteRow = async (id: string) => {
    setError('');
    setNotice('');
    try {
      await dbFetch(
        `/api/qpk/db/${encodeURIComponent(selectedTable)}/${encodeURIComponent(id)}`,
        qpkToken,
        { method: 'DELETE' }
      );
      setDeleteConfirmId(null);
      setNotice(`Deleted record ${id} from ${selectedTable}.`);
      await Promise.all([loadTables(), loadRows(selectedTable, search)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete record.');
    }
  };

  const handleExportBackup = async () => {
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/qpk/db/export', {
        headers: { Authorization: `Bearer ${qpkToken}` },
      });
      if (!res.ok) throw new Error('Unable to export database backup.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pkall-database-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setNotice('Database backup downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const text = await file.text();
      const payload = JSON.parse(text) as Record<string, unknown>;
      const res = await dbFetch<{ ok: boolean; restoredCount: number }>(
        '/api/qpk/db/import',
        qpkToken,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setNotice(`Backup restored cleanly (${res.restoredCount} records added).`);
      await Promise.all([loadTables(), loadRows(selectedTable, search)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup import failed.');
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#00FF66]/25 bg-[#0B110D] p-5">
        <div>
          <div className="flex items-center gap-2">
            <Database size={18} weight="duotone" className="text-[#00FF66]" />
            <h2 className="font-display text-sm font-bold text-white sm:text-base">
              Database Control Center
            </h2>
          </div>
          <p className="mt-1 text-[11px] text-neutral-400">
            Browse, create, edit, delete, export, and restore all permanent application tables.
          </p>
          {firestoreDbId ? (
            <p className="font-mono-tabular mt-1 text-[10px] font-semibold text-[#00FF66]">
              Connected DB: {firestoreDbId}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onSyncNow ? (
            <button
              type="button"
              disabled={syncingDb}
              onClick={() => {
                void (async () => {
                  setSyncingDb(true);
                  setError('');
                  try {
                    await onSyncNow();
                    setNotice('Catalog synced cleanly into database.');
                    await Promise.all([loadTables(), loadRows(selectedTable, search)]);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Unable to sync catalog.');
                  } finally {
                    setSyncingDb(false);
                  }
                })();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/15 px-3 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/25 disabled:opacity-60"
            >
              <ArrowsClockwise size={14} weight="bold" className={syncingDb ? 'animate-spin' : ''} />
              <span>{syncingDb ? 'Syncing...' : 'Sync Media'}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
          >
            <DownloadSimple size={14} weight="bold" />
            <span>Export JSON</span>
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs font-bold text-white hover:border-[#00FF66]/50">
            <UploadSimple size={14} weight="bold" />
            <span>Restore JSON</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportBackup(e)}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              void loadTables();
              void loadRows(selectedTable, search);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
          >
            <ArrowsClockwise size={14} weight="bold" className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {notice ? (
        <div className="flex items-center gap-2 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-2 text-xs font-semibold text-[#00FF66]">
          <CheckCircle size={15} weight="fill" className="shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss error"
            className="rounded p-1 hover:bg-red-500/20"
          >
            <X size={13} />
          </button>
        </div>
      ) : null}

      {/* Table Selector Pills Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {tables.map((t) => {
          const active = t.name === selectedTable;
          return (
            <button
              key={t.name}
              type="button"
              onClick={() => {
                setSelectedTable(t.name);
                setDeleteConfirmId(null);
              }}
              className={`rounded-2xl border p-3 text-left transition-colors ${
                active
                  ? 'border-[#00FF66] bg-[#00FF66]/15 text-white'
                  : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold">{t.label}</span>
                <span className="font-mono-tabular rounded-md bg-black/40 px-1.5 py-0.5 text-[10px] font-bold text-[#00FF66]">
                  {t.count}
                </span>
              </div>
              <p className="mt-1 truncate text-[10px] text-neutral-400">{t.name}</p>
            </button>
          );
        })}
      </div>

      {/* Selected Table Controls & Rows */}
      <div className="space-y-3 rounded-3xl border border-white/10 bg-[#0B110D] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-white">
              {activeMeta?.label || selectedTable}{' '}
              <span className="font-mono-tabular text-xs font-semibold text-[#00FF66]">
                ({total} rows)
              </span>
            </h3>
            {activeMeta?.description ? (
              <p className="text-[11px] text-neutral-400">{activeMeta.description}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <MagnifyingGlass
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search table..."
                className="w-44 rounded-xl border border-white/15 bg-[#050806] py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-[#00FF66] sm:w-56"
              />
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1 rounded-xl bg-[#00FF66] px-3 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
            >
              <Plus size={14} weight="bold" />
              <span>Add Row</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="rounded-xl border border-white/10 bg-[#050806] p-8 text-center text-xs text-neutral-400">
            Loading {selectedTable}...
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#050806] p-8 text-center text-xs text-neutral-400">
            No rows match this view.
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((row, idx) => {
              const info = summarizeRow(row);
              const isDeleting = deleteConfirmId === info.id;
              return (
                <div
                  key={`${info.id}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#050806] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-white">{info.primary}</p>
                    <p className="truncate text-[10px] text-neutral-400">{info.secondary}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(row)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#00FF66]/35 bg-[#00FF66]/10 px-2.5 py-1 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                    >
                      <PencilSimple size={12} weight="bold" />
                      <span>Edit</span>
                    </button>
                    {selectedTable !== 'appSettings' ? (
                      isDeleting ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRow(info.id)}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-bold text-white"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            className="rounded-lg border border-white/15 px-2 py-1 text-[10px] text-neutral-300"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(info.id)}
                          aria-label={`Delete ${info.id}`}
                          className="inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20"
                        >
                          <Trash size={13} />
                        </button>
                      )
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* JSON Row Editor Modal */}
      {editorOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setEditorOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveRow(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-3 rounded-3xl border border-[#00FF66]/40 bg-[#0B110D] p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">
                {editorMode === 'create'
                  ? `Create Row in ${selectedTable}`
                  : `Edit ${selectedTable} / ${editorRowId}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close editor"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <X size={16} weight="bold" />
              </button>
            </div>
            <textarea
              value={editorJson}
              onChange={(e) => setEditorJson(e.target.value)}
              spellCheck={false}
              className="font-mono-tabular h-[52vh] w-full rounded-2xl border border-white/15 bg-[#050806] p-3 text-xs leading-relaxed text-[#00FF66] outline-none focus:border-[#00FF66]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRow}
                className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
              >
                {savingRow ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
