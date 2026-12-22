import { useEffect, useRef, useState } from 'react';
import {
  ArrowsHorizontal,
  ArrowsClockwise,
  Camera,
  Check,
  CloudArrowUp,
  Database,
  FilmReel,
  Gauge,
  Image,
  MusicNotes,
  Pause,
  PencilSimple,
  Play,
  Plus,
  Scissors,
  SlidersHorizontal,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  TextT,
  Trash,
  X,
} from '@phosphor-icons/react';
import {
  HERO_TRAILER_IMG,
  GAMING_CITY_IMG,
  MUSIC_ARTIST_IMG,
  TRANSLATORS,
} from '../data/seedData.ts';
import { PK_TRANSPARENT_WATERMARK_SVG } from './PkAiLogo.tsx';
import { apiFetch } from '../lib/api.ts';
import { stampWatermarkOnFile, stampWatermarkOnImageDataUrl } from '../utils/watermark.ts';
import { detectVideoLink, generateVideoWallpaperDataUrl } from '../utils/videoLinks.ts';
import {
  deleteUploadFromFirestore,
  fetchMyFirestoreUploads,
  isFirebaseSignedIn,
  saveUploadToFirestore,
  updateUploadInFirestore,
} from '../lib/firestoreUploads.ts';
import type { MediaItem, MediaKind, PublicRuntimeConfig } from '../types/pkall.ts';
import {
  DEFAULT_REEL_EDITS,
  REEL_FILTERS,
  REEL_OVERLAY_COLORS,
  REEL_SPEED_OPTIONS,
  clampTrimRange,
  computeEffectiveReelDuration,
  formatDurationClock,
  getReelFilterCss,
  parseHashtags,
  type ReelEditSettings,
  type ReelTextPosition,
} from '../utils/reelEditor.ts';

interface UploadModalProps {
  open: boolean;
  runtimeConfig: PublicRuntimeConfig | null;
  onClose: () => void;
  onUploaded: (item: MediaItem) => void;
  onUpdated?: (item: MediaItem) => void;
  onDeleted?: (mediaId: string) => void;
}

const UPLOAD_MEDIA_TYPES: Array<{
  label: string;
  kind: MediaKind;
  defaultCategory: string;
}> = [
  { label: 'Short Reel', kind: 'reel', defaultCategory: 'Reels' },
  { label: 'Gaming Video', kind: 'gaming', defaultCategory: 'GTA V' },
  { label: 'Movie Trailer', kind: 'trailer', defaultCategory: 'Action' },
  { label: 'Agasobanuyekeinnow', kind: 'agasobanuye', defaultCategory: 'Trending Movies' },
  { label: 'Music Video', kind: 'music_video', defaultCategory: 'Afrobeats' },
  { label: 'Music Audio', kind: 'music_audio', defaultCategory: 'Afrobeats' },
];

const PK_SOUND_LIBRARY = [
  'Original Sound',
  'Emerald Pulse · Kaelen Vey',
  'City Lights Drill · Nairobi Six',
  'Kigali Nightfall · Teta Flow',
  'Global Skyline · Atlas & Nova',
  'Victory Lap · Prime Striker',
];

const QUICK_STICKERS = ['🔥 2026', '🇷🇼 Kigali', '🎬 PK All', '🎵 Vibes', '⚡ Drift'];
const QUICK_HASHTAGS = ['#fyp', '#kigali', '#pkall', '#comedy', '#music', '#dance'];

type EditorTab = 'trim' | 'filters' | 'text' | 'sound' | 'post';

export function UploadModal({
  open,
  runtimeConfig,
  onClose,
  onUploaded,
  onUpdated,
  onDeleted,
}: UploadModalProps) {
  const [modalView, setModalView] = useState<'studio' | 'database'>('studio');
  const [selectedTypeIdx, setSelectedTypeIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<EditorTab>('trim');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Reels');
  const [description, setDescription] = useState('');
  const [year, setYear] = useState('2026');
  const [qualityBadge, setQualityBadge] = useState('HD');
  const [durationLabel, setDurationLabel] = useState('02:30');
  const [artistName, setArtistName] = useState('');
  const [albumName, setAlbumName] = useState('');
  const [translatorName, setTranslatorName] = useState(TRANSLATORS[0]?.name || 'Rocky Kimomo');
  const [videoType, setVideoType] = useState<'Filme gusa' | 'Serie gusa'>('Filme gusa');
  const [movieAddress, setMovieAddress] = useState('');
  const [featured, setFeatured] = useState(false);
  const [trending, setTrending] = useState(true);
  const [popular, setPopular] = useState(false);
  const [mediaUrl, setMediaUrl] = useState('');
  const [previewVideoUrl, setPreviewVideoUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState(30);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [edits, setEdits] = useState<ReelEditSettings>({ ...DEFAULT_REEL_EDITS });

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Firestore "My Uploads DB" state
  const [dbUploads, setDbUploads] = useState<MediaItem[]>([]);
  const [dbLoading, setDbLoading] = useState(false);
  const [dbError, setDbError] = useState('');
  const [dbFilter, setDbFilter] = useState<'all' | MediaKind>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState<'public' | 'friends'>('public');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);

  const loadDatabaseUploads = async () => {
    if (!isFirebaseSignedIn()) {
      setDbUploads([]);
      setDbError('Sign in with Google to view and manage your Firestore uploads database.');
      return;
    }
    setDbLoading(true);
    setDbError('');
    try {
      const items = await fetchMyFirestoreUploads();
      setDbUploads(items);
    } catch (err) {
      setDbError(
        err instanceof Error ? err.message : 'Unable to load Firestore uploads right now.'
      );
    } finally {
      setDbLoading(false);
    }
  };

  useEffect(() => {
    if (open && isFirebaseSignedIn()) {
      void loadDatabaseUploads();
    }
  }, [open, modalView]);

  useEffect(() => {
    return () => {
      if (previewVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewVideoUrl);
      }
    };
  }, [previewVideoUrl]);

  // Apply playback speed & trim loop to live video preview
  useEffect(() => {
    const vid = videoPreviewRef.current;
    if (!vid) return;
    vid.playbackRate = edits.speed;
    vid.muted = edits.originalAudioMuted;
    vid.volume = Math.max(0, Math.min(1, edits.originalVolume / 100));
  }, [edits.speed, edits.originalAudioMuted, edits.originalVolume, previewVideoUrl, mediaUrl]);

  if (!open) return null;

  const selectedType = UPLOAD_MEDIA_TYPES[selectedTypeIdx] || UPLOAD_MEDIA_TYPES[0];
  const isReelMode = selectedType.kind === 'reel';
  const detectedLink = mediaUrl.trim() ? detectVideoLink(mediaUrl.trim()) : null;
  const activeVideoSrc = previewVideoUrl || (detectedLink?.directStreamUrl && !detectedLink.embedUrl ? detectedLink.directStreamUrl : '');
  const activePoster = thumbnailUrl || detectedLink?.autoPosterUrl || HERO_TRAILER_IMG;

  const uploadMediaFile = async (
    file: File,
    resourceType: 'video' | 'image'
  ): Promise<string> => {
    const cloudName = runtimeConfig?.cloudinaryCloudName;
    const preset = runtimeConfig?.cloudinaryUploadPreset;
    if (cloudName && preset) {
      const form = new FormData();
      form.append('file', file);
      form.append('upload_preset', preset);
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
        { method: 'POST', body: form }
      );
      if (!res.ok) throw new Error('Media upload failed');
      const data = (await res.json()) as { secure_url?: string };
      if (data.secure_url) return data.secure_url;
    }

    return await new Promise<string>((resolve, reject) => {
      if (file.size > 12_000_000) {
        reject(new Error('File exceeds 12MB upload limit.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Unable to read file'));
      reader.readAsDataURL(file);
    });
  };

  const handleVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (previewVideoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewVideoUrl);
    }
    const localBlob = URL.createObjectURL(file);
    setPreviewVideoUrl(localBlob);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
    }

    setUploading(true);
    try {
      const url = await uploadMediaFile(file, 'video');
      setMediaUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media file processing failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    setUploading(true);
    try {
      // Automatically bake the official PK All watermark onto every uploaded cover (no crop)
      const { file: stampedFile, dataUrl: stampedDataUrl } = await stampWatermarkOnFile(file);
      const cloudName = runtimeConfig?.cloudinaryCloudName;
      const preset = runtimeConfig?.cloudinaryUploadPreset;
      if (cloudName && preset) {
        const uploadedUrl = await uploadMediaFile(stampedFile, 'image');
        setThumbnailUrl(uploadedUrl);
      } else {
        setThumbnailUrl(stampedDataUrl);
      }
      setNotice('Official PK All watermark applied automatically to cover image.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image file processing failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleCaptureCoverFrame = async () => {
    const vid = videoPreviewRef.current;
    if (!vid || vid.readyState < 2) {
      setThumbnailUrl(HERO_TRAILER_IMG);
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = vid.videoWidth || 720;
      canvas.height = vid.videoHeight || 1280;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.filter = getReelFilterCss(edits.filter);
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        ctx.filter = 'none';
        const wm = new window.Image();
        await new Promise<void>((resolve) => {
          wm.onload = () => resolve();
          wm.onerror = () => resolve();
          wm.src = PK_TRANSPARENT_WATERMARK_SVG;
        });
        if (wm.naturalWidth > 0) {
          const size = Math.max(44, Math.round(Math.min(canvas.width, canvas.height) * 0.1));
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.65)';
          ctx.shadowBlur = 8;
          ctx.globalAlpha = 0.94;
          ctx.drawImage(wm, canvas.width - size - 20, 20, size, size);
          ctx.restore();
        }
        setThumbnailUrl(canvas.toDataURL('image/jpeg', 0.85));
      }
    } catch {
      setThumbnailUrl(HERO_TRAILER_IMG);
    }
  };

  const togglePreviewPlay = () => {
    const vid = videoPreviewRef.current;
    if (vid) {
      if (vid.paused) {
        void vid.play();
        setPreviewPlaying(true);
      } else {
        vid.pause();
        setPreviewPlaying(false);
      }
    } else {
      setPreviewPlaying((p) => !p);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Add a title for your Reel or media before posting.');
      setActiveTab('post');
      return;
    }
    setError('');
    setNotice('');
    setUploading(true);
    try {
      const parsedTags = parseHashtags(description);
      const finalEdits: ReelEditSettings = {
        ...edits,
        hashtags: parsedTags.length > 0 ? parsedTags : edits.hashtags,
      };
      const finalMediaUrl = detectedLink?.normalizedUrl || mediaUrl;
      const rawThumb = thumbnailUrl || detectedLink?.autoPosterUrl || '';
      const watermarkedThumb = rawThumb
        ? rawThumb.startsWith('data:image/')
          ? rawThumb
          : await stampWatermarkOnImageDataUrl(rawThumb)
        : await generateVideoWallpaperDataUrl({
            title: title.trim(),
            badge: qualityBadge.trim() || 'HD',
            duration: durationLabel.trim() || '02:30',
            providerLabel: isReelMode ? 'PK Reel' : 'PK All Video',
            baseImageUrl: detectedLink?.autoPosterUrl || null,
            vertical: isReelMode,
          });

      const finalDurationStr = isReelMode
        ? formatDurationClock(
            computeEffectiveReelDuration(edits.trimStart, edits.trimEnd, edits.speed)
          )
        : durationLabel.trim() || '02:30';

      const res = await apiFetch<{ item: MediaItem }>('/api/media/upload', {
        method: 'POST',
        body: JSON.stringify({
          kind: selectedType.kind,
          title: title.trim(),
          category,
          year: /^[0-9]{4}$/.test(year.trim()) ? year.trim() : '2026',
          qualityBadge: qualityBadge.trim() || 'HD',
          duration: finalDurationStr,
          description: description.trim() || `${title.trim()} · Published on PK All`,
          mediaUrl: finalMediaUrl,
          thumbnailUrl: watermarkedThumb || activePoster,
          artistName:
            selectedType.kind === 'music_audio' || selectedType.kind === 'music_video'
              ? artistName.trim() || undefined
              : undefined,
          albumName:
            selectedType.kind === 'music_audio' || selectedType.kind === 'music_video'
              ? albumName.trim() || undefined
              : undefined,
          translatorName:
            selectedType.kind === 'agasobanuye' ? translatorName : undefined,
          videoType:
            selectedType.kind === 'agasobanuye' ? videoType : undefined,
          movieAddress:
            selectedType.kind === 'agasobanuye' ? movieAddress.trim() : undefined,
          featured,
          trending,
          popular,
          reelEdits: isReelMode ? finalEdits : undefined,
        }),
      });

      let itemToPublish = res.item;
      if (isFirebaseSignedIn()) {
        try {
          const fsResult = await saveUploadToFirestore(res.item);
          if (fsResult.saved) {
            itemToPublish = { ...res.item, id: fsResult.id };
            setDbUploads((prev) => [itemToPublish, ...prev.filter((x) => x.id !== itemToPublish.id)]);
            if (fsResult.strippedInlineMedia) {
              setNotice('Saved metadata to Firestore (large inline file data was skipped to stay under document limits).');
            }
          }
        } catch {
          setNotice('Published locally, but Firestore cloud sync failed.');
        }
      }

      onUploaded(itemToPublish);
      setTitle('');
      setDescription('');
      setArtistName('');
      setAlbumName('');
      setMovieAddress('');
      setMediaUrl('');
      if (previewVideoUrl.startsWith('blob:')) URL.revokeObjectURL(previewVideoUrl);
      setPreviewVideoUrl('');
      setThumbnailUrl('');
      setEdits({ ...DEFAULT_REEL_EDITS });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish media.');
    } finally {
      setUploading(false);
    }
  };

  const handleStartEdit = (item: MediaItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditCategory(item.category);
    setEditDescription(item.description);
    setEditVisibility(item.reelEdits?.privacy === 'friends' ? 'friends' : 'public');
    setConfirmDeleteId(null);
    setDbError('');
  };

  const handleSaveEdit = async (item: MediaItem) => {
    if (!editTitle.trim()) {
      setDbError('Title cannot be empty.');
      return;
    }
    setSavingEdit(true);
    setDbError('');
    try {
      await updateUploadInFirestore(item.id, {
        title: editTitle.trim(),
        category: editCategory.trim() || item.category,
        description: editDescription.trim(),
        visibility: editVisibility,
      });
      const updated: MediaItem = {
        ...item,
        title: editTitle.trim(),
        category: editCategory.trim() || item.category,
        description: editDescription.trim(),
        subtitle: item.artistName
          ? `${item.artistName}${item.albumName ? ` · ${item.albumName}` : ''}`
          : `${editCategory.trim() || item.category} · ${item.year}`,
        reelEdits: item.reelEdits
          ? { ...item.reelEdits, privacy: editVisibility }
          : undefined,
      };
      setDbUploads((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
      onUpdated?.(updated);
      setEditingId(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to update upload in Firestore.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (uploadId: string) => {
    setDeletingId(uploadId);
    setDbError('');
    try {
      try {
        await apiFetch<{ deleted: boolean }>(`/api/media/${encodeURIComponent(uploadId)}`, {
          method: 'DELETE',
        });
      } catch {
        // Item may only exist in Firestore
      }
      await deleteUploadFromFirestore(uploadId);
      setDbUploads((prev) => prev.filter((x) => x.id !== uploadId));
      onDeleted?.(uploadId);
      setConfirmDeleteId(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to delete upload.');
    } finally {
      setDeletingId(null);
    }
  };

  const finalDurationSec = computeEffectiveReelDuration(
    edits.trimStart,
    edits.trimEnd,
    edits.speed
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PK All Reel Studio & Media Upload"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#00FF66]/35 bg-[#0B110D] shadow-2xl">
        {/* Top Modal Header with [+] Logo & View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-[#050806] shadow-[2px_0_0_#00FF66,-2px_0_0_#FF7A00]">
              {modalView === 'database' ? <Database size={17} weight="bold" /> : <Plus size={18} weight="bold" />}
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-white sm:text-base">
                {modalView === 'database'
                  ? 'Firestore Uploads Database'
                  : isReelMode
                    ? 'PK All Reel Studio — Edit & Post'
                    : 'Publish Media to PK All'}
              </h2>
              <p className="text-[11px] text-neutral-400">
                {modalView === 'database'
                  ? 'Manage every video, reel, trailer, and song saved in Firestore'
                  : isFirebaseSignedIn()
                    ? 'Auto-saving to Cloud Firestore · PK watermark applied on watch & download'
                    : 'PK watermark applied automatically on all uploaded media (watch & download)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl border border-white/10 bg-[#050806] p-0.5">
              <button
                type="button"
                onClick={() => setModalView('studio')}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  modalView === 'studio'
                    ? 'bg-[#00FF66] text-[#050806]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Upload
              </button>
              <button
                type="button"
                onClick={() => setModalView('database')}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  modalView === 'database'
                    ? 'bg-[#00FF66] text-[#050806]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                <Database size={13} weight="duotone" />
                <span>My DB ({dbUploads.length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close upload studio"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <X size={18} weight="bold" />
            </button>
          </div>
        </div>

        {modalView === 'database' ? (
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'reel', label: 'Reels' },
                    { id: 'gaming', label: 'Gaming' },
                    { id: 'trailer', label: 'Trailers' },
                    { id: 'agasobanuye', label: 'Agasobanuye' },
                    { id: 'music_video', label: 'Music Video' },
                    { id: 'music_audio', label: 'Music Audio' },
                  ] as Array<{ id: 'all' | MediaKind; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setDbFilter(f.id)}
                    className={`whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                      dbFilter === f.id
                        ? 'bg-[#00FF66] text-[#050806]'
                        : 'border border-white/10 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void loadDatabaseUploads()}
                disabled={dbLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-[11px] font-semibold text-[#00FF66] hover:bg-[#00FF66]/20 disabled:opacity-50"
              >
                <ArrowsClockwise size={13} weight="bold" className={dbLoading ? 'animate-spin' : ''} />
                Refresh
              </button>
            </div>

            {dbError ? (
              <div className="rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200">
                {dbError}
              </div>
            ) : null}

            {dbLoading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-14 text-neutral-400">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#00FF66]/25 border-t-[#00FF66]" />
                <p className="text-xs">Loading your Firestore database...</p>
              </div>
            ) : (
              (() => {
                const visible = dbUploads.filter(
                  (item) => dbFilter === 'all' || item.kind === dbFilter
                );
                if (visible.length === 0) {
                  return (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-[#050806] py-14 text-center">
                      <Database size={28} weight="duotone" className="text-[#00FF66]/60" />
                      <p className="text-xs font-semibold text-white">No uploads stored yet</p>
                      <p className="max-w-xs text-[11px] text-neutral-400">
                        Everything you publish in the Upload tab is automatically saved to Firestore here.
                      </p>
                      <button
                        type="button"
                        onClick={() => setModalView('studio')}
                        className="mt-1 rounded-xl bg-[#00FF66] px-4 py-1.5 text-xs font-bold text-[#050806]"
                      >
                        Upload First Item
                      </button>
                    </div>
                  );
                }
                return (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {visible.map((item) => {
                      const isEditing = editingId === item.id;
                      const isConfirmingDelete = confirmDeleteId === item.id;
                      return (
                        <div
                          key={item.id}
                          className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-[#050806] p-3"
                        >
                          <div className="flex items-start gap-3">
                            <img
                              src={item.thumbnailUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="h-16 w-20 shrink-0 rounded-xl object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="rounded bg-[#00FF66]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#00FF66]">
                                  {item.kind.replace('_', ' ')}
                                </span>
                                <span className="text-[10px] text-neutral-400">
                                  {item.reelEdits?.privacy === 'friends' ? 'Friends' : 'Public'}
                                </span>
                              </div>
                              <p className="mt-1 truncate text-xs font-bold text-white">
                                {item.title}
                              </p>
                              <p className="truncate text-[10px] text-neutral-400">
                                {item.category} · {item.year}
                              </p>
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="space-y-2 border-t border-white/10 pt-2.5">
                              <input
                                type="text"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                maxLength={140}
                                placeholder="Title"
                                className="w-full rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  value={editCategory}
                                  onChange={(e) => setEditCategory(e.target.value)}
                                  maxLength={64}
                                  placeholder="Category"
                                  className="rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                                />
                                <select
                                  value={editVisibility}
                                  onChange={(e) =>
                                    setEditVisibility(e.target.value === 'friends' ? 'friends' : 'public')
                                  }
                                  className="rounded-lg border border-white/15 bg-[#0B110D] px-2 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                                >
                                  <option value="public">Public</option>
                                  <option value="friends">Friends Only</option>
                                </select>
                              </div>
                              <textarea
                                rows={2}
                                value={editDescription}
                                onChange={(e) => setEditDescription(e.target.value)}
                                maxLength={1000}
                                placeholder="Description"
                                className="w-full rounded-lg border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-neutral-300"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingEdit}
                                  onClick={() => void handleSaveEdit(item)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66] px-2.5 py-1 text-[11px] font-bold text-[#050806] disabled:opacity-60"
                                >
                                  <Check size={12} weight="bold" />
                                  {savingEdit ? 'Saving...' : 'Save'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between border-t border-white/10 pt-2">
                              <span className="truncate text-[10px] text-neutral-500">
                                {item.mediaUrl ? 'Stream URL stored' : 'Metadata stored'}
                              </span>
                              {isConfirmingDelete ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-semibold text-neutral-300"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => void handleConfirmDelete(item.id)}
                                    className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-60"
                                  >
                                    {deletingId === item.id ? 'Deleting...' : 'Confirm Delete'}
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit(item)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-[10px] font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                                  >
                                    <PencilSimple size={11} weight="duotone" />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(item.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-semibold text-red-300 hover:bg-red-500/20"
                                  >
                                    <Trash size={11} weight="duotone" />
                                    Delete
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="grid flex-1 gap-4 overflow-y-auto p-4 sm:p-5 md:grid-cols-12">
          {/* Left Column: Vertical 9:16 TikTok Preview Stage */}
          <div className="flex flex-col items-center gap-3 md:col-span-5">
            <div className="relative aspect-[9/16] w-full max-w-[270px] overflow-hidden rounded-2xl border border-[#00FF66]/35 bg-black shadow-xl">
              <div
                className="h-full w-full transition-all duration-200"
                style={{
                  filter: getReelFilterCss(edits.filter),
                  transform: `scaleX(${edits.mirrored ? -1 : 1}) rotate(${edits.rotationDeg}deg)`,
                }}
              >
                {activeVideoSrc ? (
                  <video
                    ref={videoPreviewRef}
                    src={activeVideoSrc}
                    poster={activePoster}
                    autoPlay
                    loop
                    playsInline
                    muted={edits.originalAudioMuted}
                    onLoadedMetadata={(e) => {
                      const d = Math.max(2, Math.floor(e.currentTarget.duration || 30));
                      setVideoDurationSec(d);
                      setDurationLabel(formatDurationClock(d));
                      setEdits((prev) => ({
                        ...prev,
                        trimStart: 0,
                        trimEnd: d,
                      }));
                    }}
                    onTimeUpdate={(e) => {
                      const vid = e.currentTarget;
                      if (vid.currentTime < edits.trimStart || vid.currentTime >= edits.trimEnd) {
                        vid.currentTime = edits.trimStart;
                      }
                    }}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={activePoster}
                    alt={title || 'Reel preview'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                )}
              </div>

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/35" />

              {/* Live Text Overlay Sticker */}
              {edits.overlayText ? (
                <div
                  className={`pointer-events-none absolute left-3 right-3 z-10 text-center ${
                    edits.overlayPosition === 'top'
                      ? 'top-10'
                      : edits.overlayPosition === 'bottom'
                        ? 'bottom-20'
                        : 'top-1/2 -translate-y-1/2'
                  }`}
                >
                  <span
                    className="inline-block rounded-xl bg-black/65 px-3 py-1.5 font-display text-sm font-extrabold shadow-lg backdrop-blur-sm"
                    style={{ color: edits.overlayColor }}
                  >
                    {edits.overlayText}
                  </span>
                </div>
              ) : null}

              {/* Top Controls Overlay + Live PK All Watermark */}
              <div className="absolute left-2.5 right-2.5 top-2.5 z-20 flex items-center justify-between">
                <span className="font-mono-tabular rounded-lg bg-black/70 px-2 py-0.5 text-[10px] font-bold text-[#00FF66]">
                  {qualityBadge || 'HD'} · {edits.speed}x · {formatDurationClock(finalDurationSec)}
                </span>
                <div className="flex items-center gap-1.5">
                  <img
                    src={PK_TRANSPARENT_WATERMARK_SVG}
                    alt="PK All watermark"
                    className="pointer-events-none h-7 w-7 opacity-95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                  />
                  <button
                    type="button"
                    onClick={togglePreviewPlay}
                    aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:text-[#00FF66]"
                  >
                    {previewPlaying ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
                  </button>
                </div>
              </div>

              {/* Bottom Sound & Caption Preview */}
              <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 space-y-1">
                <p className="truncate text-xs font-bold text-white">
                  {title.trim() || 'Your New PK All Reel'}
                </p>
                {description ? (
                  <p className="line-clamp-1 text-[10px] text-neutral-300">{description}</p>
                ) : null}
                <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#00FF66]">
                  <MusicNotes size={12} weight="fill" />
                  <span className="truncate">{edits.soundTitle}</span>
                </div>
              </div>
            </div>

            {/* Quick File Pickers directly beneath preview */}
            <div className="grid w-full max-w-[270px] grid-cols-2 gap-2">
              <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#00FF66]/40 bg-[#050806] px-2.5 py-2 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/10">
                <FilmReel size={16} weight="duotone" />
                <span>{activeVideoSrc ? 'Change Video' : 'Pick Video'}</span>
                <input type="file" accept="video/*,audio/*" onChange={handleVideoFile} className="hidden" />
              </label>

              <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#050806] px-2.5 py-2 text-xs font-semibold text-neutral-200 hover:border-[#00FF66]/45">
                <Image size={16} weight="duotone" />
                <span>{thumbnailUrl ? 'Cover Set' : 'Pick Cover'}</span>
                <input type="file" accept="image/*" onChange={handleImageFile} className="hidden" />
              </label>
            </div>
          </div>

          {/* Right Column: TikTok Editor Controls + Post Form */}
          <div className="flex flex-col justify-between gap-4 md:col-span-7">
            <div className="space-y-4">
              {/* Media Type Selector */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Media Section</label>
                  <select
                    value={selectedTypeIdx}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      setSelectedTypeIdx(idx);
                      setCategory(UPLOAD_MEDIA_TYPES[idx]?.defaultCategory || 'Reels');
                    }}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  >
                    {UPLOAD_MEDIA_TYPES.map((opt, idx) => (
                      <option key={opt.label} value={idx}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300">
                    Video / Audio Link (Any Host)
                  </label>
                  <input
                    type="url"
                    value={mediaUrl.startsWith('data:') ? '' : mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder="YouTube, Vimeo, Dailymotion, Drive, Dropbox, Cloudinary, MP4..."
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                  {detectedLink ? (
                    <p className="mt-1 text-[10px] font-semibold text-[#00FF66]">
                      Source: {detectedLink.label} · Auto video wallpaper + PK watermark ready
                    </p>
                  ) : null}
                </div>
              </div>

              {/* TikTok Editor Tool Tabs */}
              {isReelMode ? (
                <div className="grid grid-cols-5 gap-1 rounded-xl border border-white/10 bg-[#050806] p-1">
                  {[
                    { id: 'trim' as EditorTab, label: 'Trim', Icon: Scissors },
                    { id: 'filters' as EditorTab, label: 'Filters', Icon: Sparkle },
                    { id: 'text' as EditorTab, label: 'Text', Icon: TextT },
                    { id: 'sound' as EditorTab, label: 'Sounds', Icon: MusicNotes },
                    { id: 'post' as EditorTab, label: 'Post', Icon: SlidersHorizontal },
                  ].map((tab) => {
                    const TabIcon = tab.Icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex min-h-[38px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition-colors sm:text-xs ${
                          activeTab === tab.id
                            ? 'bg-[#00FF66] text-[#050806]'
                            : 'text-neutral-300 hover:text-white'
                        }`}
                      >
                        <TabIcon size={14} weight="duotone" className="shrink-0" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Tab 1: Trim, Speed & Transform */}
              {isReelMode && activeTab === 'trim' ? (
                <div className="space-y-3.5 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-white">
                      <Scissors size={15} weight="duotone" className="text-[#00FF66]" />
                      Trim Clip ({formatDurationClock(edits.trimStart)} – {formatDurationClock(edits.trimEnd)})
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#00FF66]">
                      Final: {formatDurationClock(finalDurationSec)}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-[11px] text-neutral-300">
                      <span>Trim Start ({edits.trimStart}s)</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(1, videoDurationSec - 1)}
                        step={0.5}
                        value={edits.trimStart}
                        onChange={(e) => {
                          const clamped = clampTrimRange(
                            Number(e.target.value),
                            edits.trimEnd,
                            videoDurationSec
                          );
                          setEdits((prev) => ({ ...prev, ...clamped }));
                        }}
                        className="w-full accent-[#00FF66]"
                      />
                    </label>

                    <label className="space-y-1 text-[11px] text-neutral-300">
                      <span>Trim End ({edits.trimEnd}s)</span>
                      <input
                        type="range"
                        min={1}
                        max={videoDurationSec}
                        step={0.5}
                        value={edits.trimEnd}
                        onChange={(e) => {
                          const clamped = clampTrimRange(
                            edits.trimStart,
                            Number(e.target.value),
                            videoDurationSec
                          );
                          setEdits((prev) => ({ ...prev, ...clamped }));
                        }}
                        className="w-full accent-[#00FF66]"
                      />
                    </label>
                  </div>

                  <div>
                    <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-neutral-300">
                      <Gauge size={14} weight="duotone" className="text-[#00FF66]" />
                      Playback Speed
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {REEL_SPEED_OPTIONS.map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setEdits((prev) => ({ ...prev, speed: spd }))}
                          className={`min-h-[40px] rounded-xl border text-xs font-bold ${
                            edits.speed === spd
                              ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                              : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-white/25'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEdits((prev) => ({ ...prev, mirrored: !prev.mirrored }))
                      }
                      className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                        edits.mirrored
                          ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                          : 'border-white/10 bg-[#0B110D] text-neutral-300'
                      }`}
                    >
                      <ArrowsHorizontal size={15} weight="duotone" />
                      Flip Mirror
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setEdits((prev) => ({
                          ...prev,
                          rotationDeg: (((prev.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
                        }))
                      }
                      className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B110D] px-3 text-xs font-semibold text-neutral-300 hover:border-[#00FF66]/45"
                    >
                      <ArrowsClockwise size={15} weight="duotone" />
                      Rotate ({edits.rotationDeg}°)
                    </button>

                    <button
                      type="button"
                      onClick={handleCaptureCoverFrame}
                      className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0B110D] px-3 text-xs font-semibold text-neutral-300 hover:border-[#00FF66]/45"
                    >
                      <Camera size={15} weight="duotone" />
                      Capture Cover Frame
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Tab 2: Filters & Cover Presets */}
              {isReelMode && activeTab === 'filters' ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                  <p className="text-xs font-semibold text-white">Color Grading &amp; Filters</p>
                  <div className="grid grid-cols-3 gap-2">
                    {REEL_FILTERS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setEdits((prev) => ({ ...prev, filter: preset.id }))}
                        className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 text-xs font-semibold transition-colors ${
                          edits.filter === preset.id
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-white/25'
                        }`}
                      >
                        <span
                          className={`h-7 w-full rounded-lg bg-gradient-to-r ${preset.swatchClass}`}
                        />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-neutral-300">
                      Quick Cover Backdrops
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { label: 'Cinema', img: HERO_TRAILER_IMG },
                        { label: 'Neon City', img: GAMING_CITY_IMG },
                        { label: 'Studio Stage', img: MUSIC_ARTIST_IMG },
                      ].map((bg) => (
                        <button
                          key={bg.label}
                          type="button"
                          onClick={async () => {
                            const stamped = await stampWatermarkOnImageDataUrl(bg.img);
                            setThumbnailUrl(stamped);
                          }}
                          className="overflow-hidden rounded-xl border border-white/15 bg-[#0B110D] text-center hover:border-[#00FF66]"
                        >
                          <img
                            src={bg.img}
                            alt={bg.label}
                            referrerPolicy="no-referrer"
                            className="h-12 w-full object-cover"
                          />
                          <span className="block py-1 text-[10px] font-medium text-neutral-300">
                            {bg.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Tab 3: Text Overlay & Stickers */}
              {isReelMode && activeTab === 'text' ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-white">
                      On-Video Text Overlay
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={edits.overlayText}
                      onChange={(e) =>
                        setEdits((prev) => ({ ...prev, overlayText: e.target.value }))
                      }
                      placeholder="Add bold text over your video..."
                      className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-neutral-400">Text Color:</span>
                      {REEL_OVERLAY_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setEdits((prev) => ({ ...prev, overlayColor: hex }))}
                          aria-label={`Color ${hex}`}
                          className={`h-7 w-7 rounded-full border-2 ${
                            edits.overlayColor === hex ? 'border-[#00FF66] scale-110' : 'border-white/25'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      {(['top', 'center', 'bottom'] as ReelTextPosition[]).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() =>
                            setEdits((prev) => ({ ...prev, overlayPosition: pos }))
                          }
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize ${
                            edits.overlayPosition === pos
                              ? 'bg-[#00FF66] text-[#050806]'
                              : 'border border-white/10 bg-[#0B110D] text-neutral-300'
                          }`}
                        >
                          {pos}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 text-[11px] text-neutral-400">Quick Stickers</p>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_STICKERS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            setEdits((prev) => ({
                              ...prev,
                              overlayText: prev.overlayText ? `${prev.overlayText} ${st}` : st,
                            }))
                          }
                          className="rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs font-medium text-white hover:border-[#00FF66]"
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Tab 4: Sounds & Audio Mix */}
              {isReelMode && activeTab === 'sound' ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-white">
                      Select PK All Sound / Music
                    </label>
                    <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                      {PK_SOUND_LIBRARY.map((track) => (
                        <button
                          key={track}
                          type="button"
                          onClick={() => setEdits((prev) => ({ ...prev, soundTitle: track }))}
                          className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium ${
                            edits.soundTitle === track
                              ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                              : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-white/25'
                          }`}
                        >
                          <MusicNotes size={14} weight="duotone" className="shrink-0" />
                          <span className="truncate">{track}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setEdits((prev) => ({
                          ...prev,
                          originalAudioMuted: !prev.originalAudioMuted,
                        }))
                      }
                      className={`flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                        edits.originalAudioMuted
                          ? 'border-amber-400/50 bg-amber-400/10 text-amber-300'
                          : 'border-white/15 bg-[#0B110D] text-white'
                      }`}
                    >
                      {edits.originalAudioMuted ? (
                        <SpeakerSlash size={15} weight="duotone" />
                      ) : (
                        <SpeakerHigh size={15} weight="duotone" />
                      )}
                      {edits.originalAudioMuted ? 'Original Audio Muted' : 'Original Audio On'}
                    </button>

                    <label className="flex flex-1 items-center gap-2 text-[11px] text-neutral-300">
                      <span>Sound Mix ({edits.soundVolume}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={edits.soundVolume}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            soundVolume: Number(e.target.value),
                          }))
                        }
                        className="flex-1 accent-[#00FF66]"
                      />
                    </label>
                  </div>
                </div>
              ) : null}

              {/* Always show Title/Caption fields when not in Reel mode OR when on Caption & Post tab */}
              {!isReelMode || activeTab === 'post' ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-[#050806] p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-neutral-300">Title</label>
                      <input
                        type="text"
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. Kigali Night Drift 2026"
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-300">
                        {selectedType.kind === 'gaming' ? 'Game / Genre' : 'Category'}
                      </label>
                      {selectedType.kind === 'gaming' ? (
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                        >
                          <option value="GTA V">GTA V</option>
                          <option value="EA Sports FC 26">EA Sports FC 26</option>
                          <option value="Fortnite">Fortnite</option>
                          <option value="Minecraft">Minecraft</option>
                          <option value="Call of Duty">Call of Duty</option>
                          <option value="Gangstar Real">Gangstar Real</option>
                          <option value="Racing">Racing</option>
                          <option value="Free Fire">Free Fire</option>
                        </select>
                      ) : (
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                        >
                          <option value="Reels">Reels</option>
                          <option value="Comedy">Comedy</option>
                          <option value="Cartoon">Cartoon</option>
                          <option value="Drama">Drama</option>
                          <option value="Action">Action</option>
                          <option value="Trending Movies">Trending Movies</option>
                          <option value="Afrobeats">Afrobeats</option>
                          <option value="Hip Hop">Hip Hop</option>
                          <option value="Drill">Drill</option>
                          <option value="Worship">Worship</option>
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Exact Catalog Structure Fields matching built-in PK All media */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-medium text-neutral-400">
                        Quality / EP
                      </label>
                      <input
                        type="text"
                        value={qualityBadge}
                        onChange={(e) => setQualityBadge(e.target.value)}
                        placeholder={selectedType.kind === 'agasobanuye' && videoType === 'Serie gusa' ? 'S1 EP1 · HD' : '4K / HD'}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-neutral-400">
                        Year
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        value={year}
                        onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="2026"
                        className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 font-mono-tabular text-xs text-white outline-none focus:border-[#00FF66]"
                      />
                    </div>
                  </div>

                  {selectedType.kind === 'music_audio' || selectedType.kind === 'music_video' ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className="block text-[10px] font-medium text-neutral-400">
                          Artist Name
                        </label>
                        <input
                          type="text"
                          value={artistName}
                          onChange={(e) => setArtistName(e.target.value)}
                          placeholder="e.g. Bruce Melodie"
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-neutral-400">
                          Album / EP
                        </label>
                        <input
                          type="text"
                          value={albumName}
                          onChange={(e) => setAlbumName(e.target.value)}
                          placeholder="e.g. Single 2026"
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        />
                      </div>
                    </div>
                  ) : null}

                  {selectedType.kind === 'agasobanuye' ? (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div>
                        <label className="block text-[10px] font-medium text-neutral-400">
                          Translator
                        </label>
                        <select
                          value={translatorName}
                          onChange={(e) => setTranslatorName(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        >
                          {TRANSLATORS.map((t) => (
                            <option key={t.id} value={t.name}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-neutral-400">
                          Format
                        </label>
                        <select
                          value={videoType}
                          onChange={(e) =>
                            setVideoType(
                              e.target.value === 'Serie gusa' ? 'Serie gusa' : 'Filme gusa'
                            )
                          }
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        >
                          <option value="Filme gusa">Filme gusa</option>
                          <option value="Serie gusa">Serie gusa</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-neutral-400">
                          Movie Address
                        </label>
                        <input
                          type="text"
                          value={movieAddress}
                          onChange={(e) => setMovieAddress(e.target.value)}
                          placeholder="Optional mirror link"
                          className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        />
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B110D] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200">
                      <input
                        type="checkbox"
                        checked={featured}
                        onChange={(e) => setFeatured(e.target.checked)}
                        className="accent-[#00FF66]"
                      />
                      Featured
                    </label>
                    <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B110D] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200">
                      <input
                        type="checkbox"
                        checked={trending}
                        onChange={(e) => setTrending(e.target.checked)}
                        className="accent-[#00FF66]"
                      />
                      Trending
                    </label>
                    <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B110D] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200">
                      <input
                        type="checkbox"
                        checked={popular}
                        onChange={(e) => setPopular(e.target.checked)}
                        className="accent-[#00FF66]"
                      />
                      Popular
                    </label>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-300">
                      Caption &amp; Hashtags
                    </label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe your media and add #hashtags..."
                      className="mt-1 w-full rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                    {isReelMode ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {QUICK_HASHTAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() =>
                              setDescription((prev) =>
                                prev.includes(tag) ? prev : `${prev} ${tag}`.trim()
                              )
                            }
                            className="rounded-lg border border-white/10 bg-[#0B110D] px-2 py-1 text-[11px] font-medium text-[#00FF66] hover:border-[#00FF66]"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {isReelMode ? (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <select
                        aria-label="Who can view this Reel"
                        value={edits.privacy}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            privacy: e.target.value === 'friends' ? 'friends' : 'public',
                          }))
                        }
                        className="rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                      >
                        <option value="public">Public (Everyone)</option>
                        <option value="friends">Friends Only</option>
                      </select>

                      <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0B110D] px-3 py-2 text-xs text-neutral-200">
                        <input
                          type="checkbox"
                          checked={edits.allowComments}
                          onChange={(e) =>
                            setEdits((prev) => ({ ...prev, allowComments: e.target.checked }))
                          }
                          className="accent-[#00FF66]"
                        />
                        Allow Comments
                      </label>

                      <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0B110D] px-3 py-2 text-xs text-neutral-200">
                        <input
                          type="checkbox"
                          checked={edits.allowReposts}
                          onChange={(e) =>
                            setEdits((prev) => ({ ...prev, allowReposts: e.target.checked }))
                          }
                          className="accent-[#00FF66]"
                        />
                        Allow Duet / Repost
                      </label>
                    </div>
                  ) : null}
                </div>
              ) : (
                /* Compact Title Input visible across Trim/Filter/Text/Sound tabs so one-click publish works anytime */
                <div>
                  <label className="block text-xs font-medium text-neutral-300">
                    Reel Title (Required to Post)
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Kigali Night Drift 2026"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              )}
            </div>

            {notice ? (
              <p className="rounded-xl border border-[#00FF66]/30 bg-[#00FF66]/10 px-3 py-2 text-xs text-[#00FF66]">
                {notice}
              </p>
            ) : null}

            {error ? (
              <p className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2.5 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-white/15 px-4 text-xs font-semibold text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#00FF66] px-5 text-xs font-bold text-[#050806] hover:bg-[#00E676] disabled:opacity-60"
              >
                <CloudArrowUp size={16} weight="bold" />
                {uploading ? 'Processing Media...' : isReelMode ? 'Post Reel to PK All' : 'Publish to PK All'}
              </button>
            </div>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
