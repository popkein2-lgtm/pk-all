import { useState } from 'react';
import { Check, ListPlus, MusicNotes, Plus, Trash, X } from '@phosphor-icons/react';
import type { MediaItem } from '../types/pkall.ts';
import type { MusicPlaylist } from '../utils/musicPlaylists.ts';

interface PlaylistSaveModalProps {
  open: boolean;
  track: MediaItem | null;
  playlists: MusicPlaylist[];
  onClose: () => void;
  onCreatePlaylist: (name: string, initialTrackId?: string) => void;
  onToggleTrack: (playlistId: string, trackId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
}

export function PlaylistSaveModal({
  open,
  track,
  playlists,
  onClose,
  onCreatePlaylist,
  onToggleTrack,
  onDeletePlaylist,
}: PlaylistSaveModalProps) {
  const [newName, setNewName] = useState('');

  if (!open || !track) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newName.trim();
    if (!cleaned) return;
    onCreatePlaylist(cleaned, track.id);
    setNewName('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050806]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Save to playlist"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[#00FF66]/35 bg-[#0B110D] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <ListPlus size={18} weight="duotone" className="shrink-0 text-[#00FF66]" />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-white">Save to Playlist</h2>
              <p className="truncate text-[11px] text-neutral-400">
                {track.title} · {track.artistName || track.creatorName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist modal"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 text-neutral-300 hover:text-white"
          >
            <X size={15} weight="bold" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="flex items-center gap-2 border-b border-white/10 p-4">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={48}
            placeholder="New playlist name (e.g., Night Drive)"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#00FF66] px-3 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-45"
          >
            <Plus size={14} weight="bold" />
            <span>Create</span>
          </button>
        </form>

        <div className="max-h-72 space-y-2 overflow-y-auto p-4">
          {playlists.length === 0 ? (
            <div className="py-6 text-center">
              <MusicNotes size={26} weight="duotone" className="mx-auto text-neutral-500" />
              <p className="mt-2 text-xs text-neutral-400">
                Create your first playlist above to save {track.title}.
              </p>
            </div>
          ) : (
            playlists.map((pl) => {
              const saved = pl.trackIds.includes(track.id);
              return (
                <div
                  key={pl.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl border p-2.5 transition-colors ${
                    saved
                      ? 'border-[#00FF66]/55 bg-[#00FF66]/10'
                      : 'border-white/10 bg-[#050806] hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleTrack(pl.id, track.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                        saved
                          ? 'border-[#00FF66] bg-[#00FF66] text-[#050806]'
                          : 'border-white/20 bg-[#0B110D] text-neutral-400'
                      }`}
                    >
                      {saved ? <Check size={14} weight="bold" /> : <Plus size={14} weight="bold" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-white">{pl.name}</p>
                      <p className="font-mono-tabular text-[10px] text-neutral-400">
                        {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(pl.id)}
                    aria-label={`Delete playlist ${pl.name}`}
                    title={`Delete ${pl.name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 text-neutral-400 hover:border-red-400/45 hover:text-red-300"
                  >
                    <Trash size={14} weight="duotone" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex justify-end border-t border-white/10 bg-[#050806]/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#00FF66] px-4 py-1.5 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
