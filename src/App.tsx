import { useEffect, useRef, useState } from 'react';
import { BottomNav } from './components/BottomNav.tsx';
import { LanguageModal } from './components/LanguageModal.tsx';
import { MirrorBootLoader, MirrorShatterLoader } from './components/MirrorShatterLoader.tsx';
import { PremiumModal } from './components/PremiumModal.tsx';
import { ShareModal } from './components/ShareModal.tsx';
import { UploadModal } from './components/UploadModal.tsx';
import { INITIAL_MEDIA } from './data/seedData.ts';
import { apiFetch, getAuthToken, setAuthToken } from './lib/api.ts';
import { firebaseSignOut, subscribeToAuthState } from './lib/firebase.ts';
import {
  fetchMyFirestoreUploads,
  fetchPublicFirestoreUploads,
  isFirebaseSignedIn,
} from './lib/firestoreUploads.ts';
import { AgasobanuyePage } from './pages/AgasobanuyePage.tsx';
import { AiPage } from './pages/AiPage.tsx';
import { GamingPage, MarketPage, SportsPage } from './pages/ExploreMorePages.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { KeinLitePage } from './pages/KeinLitePage.tsx';
import { LoginRegisterPage } from './pages/LoginRegisterPage.tsx';
import { MusicPage } from './pages/MusicPage.tsx';
import { QpkDashboardPage } from './pages/QpkDashboardPage.tsx';
import { VideoPage } from './pages/VideoPage.tsx';
import { canWatchAgasobanuye } from './utils/region.ts';
import { applyAppTheme, getSavedAppTheme } from './utils/appThemes.ts';
import { recordWatchSignal } from './utils/watchBot.ts';
import { upgradeMediaItemPoster } from './utils/originalVideoCatalog.ts';
import type {
  LanguageCode,
  MediaItem,
  PageId,
  PublicRuntimeConfig,
  UserProfile,
} from './types/pkall.ts';

function loadSavedLang(): LanguageCode {
  try {
    const saved = localStorage.getItem('pkall-language');
    if (saved === 'rw' || saved === 'fr' || saved === 'en') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'rw';
}

const PAGE_LOADER_LABELS: Record<PageId, string> = {
  home: 'Opening Home...',
  video: 'Opening Videos & Reels...',
  music: 'Opening Music Studio...',
  agasobanuye: 'Opening Agasobanuyekeinnow...',
  gaming: 'Opening 8K Gaming Hub...',
  sports: 'Opening Sports Center...',
  chat: 'Opening Kein Lite...',
  ai: 'Opening PK AI...',
  market: 'Opening PK Market...',
};

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activePage, setActivePage] = useState<PageId>('home');
  const [lang, setLang] = useState<LanguageCode>(loadSavedLang);

  const [media, setMedia] = useState<MediaItem[]>(INITIAL_MEDIA);
  const [runtimeConfig, setRuntimeConfig] = useState<PublicRuntimeConfig | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [pendingShareMedia, setPendingShareMedia] = useState<MediaItem | null>(null);

  const [premiumOpen, setPremiumOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [qpkOpen, setQpkOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<MediaItem | null>(null);
  const [videoInitialCategory, setVideoInitialCategory] = useState<'All' | 'Reels'>('All');
  const [mirrorLoader, setMirrorLoader] = useState<{ id: number; label: string } | null>(null);
  const pendingSwitchRef = useRef<(() => void) | null>(null);

  const launchMirrorTransition = (label: string, onSwitch: () => void) => {
    pendingSwitchRef.current = onSwitch;
    setMirrorLoader({ id: Date.now() + Math.random(), label });
  };

  const handleMirrorSwitch = () => {
    const fn = pendingSwitchRef.current;
    pendingSwitchRef.current = null;
    if (fn) fn();
  };

  const handleMirrorComplete = () => {
    setMirrorLoader(null);
  };

  useEffect(() => {
    applyAppTheme(getSavedAppTheme());
    void (async () => {
      try {
        const cfg = await apiFetch<PublicRuntimeConfig>('/api/config');
        setRuntimeConfig(cfg);
      } catch {
        // Fallback defaults handled by components
      }
    })();
  }, []);

  // Restore existing session token (username/password) & auto-login returning Google users on boot
  useEffect(() => {
    let active = true;
    const savedToken = getAuthToken();
    if (savedToken) {
      void (async () => {
        try {
          const data = await apiFetch<{ user: UserProfile }>('/api/auth/me');
          if (!active) return;
          setUser(data.user);
          void refreshMedia();
        } catch {
          if (!active) return;
          setAuthToken(null);
        } finally {
          if (active) setCheckingAuth(false);
        }
      })();
      return () => {
        active = false;
      };
    }

    const unsubscribe = subscribeToAuthState(async (firebaseUser) => {
      if (!active) return;
      if (!firebaseUser) {
        setCheckingAuth(false);
        return;
      }
      try {
        const idToken = await firebaseUser.getIdToken();
        const data = await apiFetch<{ token: string; user: UserProfile }>(
          '/api/auth/google',
          {
            method: 'POST',
            body: JSON.stringify({ idToken, mode: 'auto' }),
          }
        );
        if (!active) return;
        setAuthToken(data.token);
        setUser(data.user);
        void refreshMedia();
      } catch {
        // Fall back to login screen if token exchange fails
      } finally {
        if (active) setCheckingAuth(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleSelectLanguage = (nextLang: LanguageCode) => {
    setLang(nextLang);
    try {
      localStorage.setItem('pkall-language', nextLang);
    } catch {
      // Ignore storage access errors
    }
  };

  const refreshMedia = async () => {
    try {
      const res = await apiFetch<{ media: MediaItem[] }>('/api/media');
      let combined = res.media;
      if (isFirebaseSignedIn()) {
        try {
          const [mine, pub] = await Promise.all([
            fetchMyFirestoreUploads(),
            fetchPublicFirestoreUploads(),
          ]);
          const fsMap = new Map<string, MediaItem>();
          for (const item of [...pub, ...mine]) {
            fsMap.set(item.id, item);
          }
          const fsItems = Array.from(fsMap.values()).sort(
            (a, b) => b.createdAt - a.createdAt
          );
          const serverOnly = res.media.filter((m) => !fsMap.has(m.id));
          combined = [...fsItems, ...serverOnly];
        } catch {
          // Keep server feed if Firestore read fails transiently
        }
      }
      setMedia(combined.map(upgradeMediaItemPoster));
    } catch {
      // Keep current list on transient error
    }
  };

  // Enforce automatic watermark re-activation at the exact paid date, hour, minute & second
  useEffect(() => {
    if (!user?.premiumExpiresAt) return;
    const interval = window.setInterval(() => {
      if (user.premiumExpiresAt && Date.now() >= user.premiumExpiresAt) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                premiumExpiresAt: null,
                premiumPlanLabel: null,
                premiumPaidAt: null,
                premiumScreenshotUrl: null,
                premiumScreenshotName: null,
                premiumTransactionRef: null,
                premiumReceiverPhone: null,
              }
            : null
        );
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [user?.premiumExpiresAt]);

  // Cinematic mirror-shatter + orange orbit transition across all icons and media launches
  const triggerPageTransition = (target: PageId, labelOverride?: string) => {
    if (target === activePage && !labelOverride) return;
    const label = labelOverride || PAGE_LOADER_LABELS[target];
    launchMirrorTransition(label, () => {
      setActivePage(target);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  };

  const handleOpenUpload = () => {
    launchMirrorTransition('Opening Qpk Access...', () => {
      setQpkOpen(true);
    });
  };

  const handleOpenQpk = () => {
    launchMirrorTransition('Opening Qpk Dashboard...', () => {
      setQpkOpen(true);
    });
  };

  const handleAuthSuccess = (loggedUser: UserProfile) => {
    void refreshMedia();
    launchMirrorTransition('Welcome to PK All...', () => {
      setUser(loggedUser);
      setActivePage('home');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
  };

  const handleLogout = () => {
    void firebaseSignOut().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setActivePage('home');
    setUnreadChatCount(0);
    setPendingShareMedia(null);
  };

  const handleUserUpdated = (updated: UserProfile) => {
    const countryChanged =
      updated.isRwanda !== user?.isRwanda ||
      canWatchAgasobanuye(updated) !== canWatchAgasobanuye(user);
    setUser(updated);
    if (countryChanged) {
      void refreshMedia();
    }
  };

  const handleToggleWatchlist = async (mediaId: string) => {
    const targetItem = media.find((m) => m.id === mediaId);
    if (user && targetItem && !(user.watchlist || []).includes(mediaId)) {
      recordWatchSignal(user.id, targetItem, 'watchlist');
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/watchlist', {
        method: 'POST',
        body: JSON.stringify({ mediaId }),
      });
      setUser(res.user);
    } catch {
      // Ignore transient errors
    }
  };

  const handleToggleFollow = async (targetUserId: string) => {
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/friends/follow', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setUser(res.user);
    } catch {
      // Ignore transient errors
    }
  };

  const handleSendToChat = (item: MediaItem) => {
    setPendingShareMedia(item);
    triggerPageTransition('chat');
  };

  const handleShareMediaItem = (item: MediaItem) => {
    if (user) {
      recordWatchSignal(user.id, item, 'share');
    }
    setShareTarget(item);
  };

  const handleOpenWatchMedia = (item: MediaItem) => {
    if (user) {
      recordWatchSignal(user.id, item, 'view');
    }
    const shortTitle = item.title.length > 34 ? `${item.title.slice(0, 34)}…` : item.title;
    if (item.kind === 'agasobanuye') {
      triggerPageTransition('agasobanuye', `Opening ${shortTitle}`);
    } else if (item.kind === 'music_audio' || item.kind === 'music_video') {
      triggerPageTransition('music', `Playing ${shortTitle}`);
    } else if (item.kind === 'gaming') {
      triggerPageTransition('gaming', `Loading ${shortTitle}`);
    } else {
      triggerPageTransition('video', `Opening ${shortTitle}`);
    }
  };

  const handleMediaUpdated = (updatedItem: MediaItem) => {
    const clean = upgradeMediaItemPoster(updatedItem);
    setMedia((prev) => prev.map((m) => (m.id === clean.id ? clean : m)));
  };

  const handleMediaDeleted = (mediaId: string) => {
    setMedia((prev) => prev.filter((m) => m.id !== mediaId));
  };

  const handleMediaCreated = (newItem: MediaItem) => {
    const clean = upgradeMediaItemPoster(newItem);
    setMedia((prev) => [clean, ...prev]);
    if (newItem.kind === 'reel') {
      setVideoInitialCategory('Reels');
      triggerPageTransition('video');
    } else if (newItem.kind === 'music_audio' || newItem.kind === 'music_video') {
      triggerPageTransition('music');
    } else if (newItem.kind === 'gaming') {
      triggerPageTransition('gaming');
    } else if (newItem.kind === 'agasobanuye') {
      triggerPageTransition('agasobanuye');
    } else {
      setVideoInitialCategory('All');
      triggerPageTransition('video');
    }
  };

  const loaderOverlay = mirrorLoader ? (
    <MirrorShatterLoader
      key={mirrorLoader.id}
      active
      label={mirrorLoader.label}
      onSwitchContent={handleMirrorSwitch}
      onComplete={handleMirrorComplete}
    />
  ) : null;

  if (qpkOpen) {
    return (
      <>
        <QpkDashboardPage
          runtimeConfig={runtimeConfig}
          onBack={() =>
            launchMirrorTransition('Returning to Login...', () => setQpkOpen(false))
          }
          onMediaChanged={() => {
            void refreshMedia();
          }}
        />
        {loaderOverlay}
      </>
    );
  }

  if (checkingAuth) {
    return <MirrorBootLoader />;
  }

  if (!user) {
    return (
      <>
        <LoginRegisterPage
          onSuccess={handleAuthSuccess}
          onOpenQpk={handleOpenQpk}
        />
        {loaderOverlay}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#050806] text-[#F2F7F4]">
      {activePage === 'home' ? (
        <HomePage
          user={user}
          media={media}
          lang={lang}
          unreadChatCount={unreadChatCount}
          runtimeConfig={runtimeConfig}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
          onOpenLanguage={() => setLanguageOpen(true)}
          onOpenUpload={handleOpenUpload}
          onShareItem={handleShareMediaItem}
          onToggleWatchlist={handleToggleWatchlist}
          onWatchItem={handleOpenWatchMedia}
        />
      ) : activePage === 'video' ? (
        <VideoPage
          user={user}
          media={media}
          lang={lang}
          initialCategory={videoInitialCategory}
          onMediaUpdated={handleMediaUpdated}
          onToggleWatchlist={handleToggleWatchlist}
          onSendToChat={handleSendToChat}
          onOpenUpload={handleOpenUpload}
          onOpenPremium={() => setPremiumOpen(true)}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'music' ? (
        <MusicPage
          user={user}
          media={media}
          onOpenPremium={() => setPremiumOpen(true)}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'chat' ? (
        <KeinLitePage
          user={user}
          media={media}
          lang={lang}
          runtimeConfig={runtimeConfig}
          pendingShareMedia={pendingShareMedia}
          onClearPendingShare={() => setPendingShareMedia(null)}
          onUserUpdated={handleUserUpdated}
          onSelectLanguage={handleSelectLanguage}
          onToggleFollow={handleToggleFollow}
          onOpenPremium={() => setPremiumOpen(true)}
          onUnreadTotalChange={setUnreadChatCount}
          onOpenWatchMedia={handleOpenWatchMedia}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'ai' ? (
        <AiPage
          user={user}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
        />
      ) : activePage === 'agasobanuye' ? (
        <AgasobanuyePage
          user={user}
          media={media}
          lang={lang}
          runtimeConfig={runtimeConfig}
          onMediaUpdated={handleMediaUpdated}
          onToggleWatchlist={handleToggleWatchlist}
          onSendToChat={handleSendToChat}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
        />
      ) : activePage === 'sports' ? (
        <SportsPage
          user={user}
          media={media}
          onShareItem={handleShareMediaItem}
          onNavigate={triggerPageTransition}
        />
      ) : activePage === 'gaming' ? (
        <GamingPage
          user={user}
          media={media}
          onNavigate={triggerPageTransition}
          onOpenPremium={() => setPremiumOpen(true)}
          onShareItem={handleShareMediaItem}
        />
      ) : (
        <MarketPage user={user} onNavigate={triggerPageTransition} />
      )}

      <BottomNav
        activePage={activePage}
        lang={lang}
        unreadChatCount={unreadChatCount}
        points={user.points ?? 2450}
        onNavigate={triggerPageTransition}
        onOpenUpload={handleOpenUpload}
        onLogout={handleLogout}
      />

      <LanguageModal
        open={languageOpen}
        currentLang={lang}
        onSelect={handleSelectLanguage}
        onClose={() => setLanguageOpen(false)}
      />

      <PremiumModal
        open={premiumOpen}
        user={user}
        onClose={() => setPremiumOpen(false)}
        onUpdatedUser={handleUserUpdated}
      />

      {/* Upload & Delete are restricted exclusively to the password-protected Qpk Dashboard */}

      <ShareModal
        open={Boolean(shareTarget)}
        title={shareTarget?.title || 'PK All'}
        shareUrl={
          typeof window !== 'undefined'
            ? shareTarget?.id
              ? `${window.location.origin}/?watch=${encodeURIComponent(shareTarget.id)}`
              : `${window.location.origin}/pkall/home`
            : 'https://pkall.app/pkall/home'
        }
        whatsappChannelUrl={
          runtimeConfig?.whatsappChannelUrl ||
          'https://whatsapp.com/channel/0029VaPKAllChannel'
        }
        onClose={() => setShareTarget(null)}
      />

      {loaderOverlay}
    </div>
  );
}
