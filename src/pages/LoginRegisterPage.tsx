import { useState } from 'react';
import {
  Eye,
  EyeSlash,
  GlobeHemisphereWest,
  ShieldWarning,
  UserCheck,
} from '@phosphor-icons/react';
import { COUNTRIES, HERO_TRAILER_IMG } from '../data/seedData.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { signInWithGooglePopup, syncUserAccountRecord } from '../lib/firebase.ts';
import type { UserProfile } from '../types/pkall.ts';
import {
  FacebookLogo,
  InstagramLogo,
  TelegramLogo,
  ThreadsLogo,
  TikTokLogo,
  WhatsAppChannelLogo,
  WhatsAppLogo,
  XLogo,
  YouTubeLogo,
} from '../components/SocialIcons2026.tsx';
import { PkBrandLogo } from '../components/PkAiLogo.tsx';
import { formatLocalPrice, getCountryBilling } from '../utils/billing.ts';
import { canWatchAgasobanuye } from '../utils/region.ts';

interface LoginRegisterPageProps {
  onSuccess: (user: UserProfile) => void;
  onOpenQpk?: () => void;
}

export function LoginRegisterPage({ onSuccess, onOpenQpk }: LoginRegisterPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>(() => {
    if (typeof window === 'undefined') return 'register';
    try {
      return window.localStorage.getItem('pkall-has-account') === '1' ? 'login' : 'register';
    } catch {
      return 'register';
    }
  });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [countryCode, setCountryCode] = useState('RW');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestSignIn, setSuggestSignIn] = useState(false);

  const selectedCountry = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[0];

  const markHasAccount = () => {
    try {
      window.localStorage.setItem('pkall-has-account', '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuggestSignIn(false);

    const cleanUsername = username.trim();
    if (cleanUsername.length < 2) {
      setError('Enter your username (at least 2 characters).');
      return;
    }
    if (mode === 'register' && password.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }
    if (mode === 'login' && !password) {
      setError('Enter your password to sign in.');
      return;
    }
    if (mode === 'register' && !acceptedTerms) {
      setError('Please check the Terms & Conditions box before creating your account.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const data = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          username: cleanUsername,
          password,
          countryCode,
          acceptedTerms,
        }),
      });
      setAuthToken(data.token);
      markHasAccount();
      onSuccess(data.user);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Authentication failed. Check your username and password.';
      setError(message);
      if (mode === 'register' && /already registered/i.test(message)) {
        setSuggestSignIn(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError('');
    if (mode === 'register' && !acceptedTerms) {
      setError('Please check the Terms & Conditions box before continuing with Google.');
      return;
    }

    setGoogleLoading(true);
    try {
      const { user: firebaseUser, idToken } = await signInWithGooglePopup();
      const data = await apiFetch<{
        token: string;
        user: UserProfile;
        isNewUser: boolean;
      }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({
          idToken,
          countryCode,
          acceptedTerms,
          mode,
        }),
      });
      setAuthToken(data.token);
      markHasAccount();
      void syncUserAccountRecord(firebaseUser, data.user.countryCode);
      onSuccess(data.user);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code || '')
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setError('Pop-up blocked by your browser. Allow pop-ups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          'This domain is not authorized for Google Sign-In yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Google sign-in failed. Please try again.'
        );
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#04140B] p-4">
      <div className="pointer-events-none absolute inset-0">
        <img
          src={HERO_TRAILER_IMG}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="h-full w-full scale-110 object-cover opacity-30 blur-2xl"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#00FF66]/20 via-[#04140B]/85 to-[#00E676]/15 backdrop-blur-xl" />
      </div>

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#00FF66]/35 bg-[#07110B]/88 p-6 shadow-2xl shadow-black/70 backdrop-blur-xl sm:p-7">
        {/* Centered PK All Logo prominently displaying PK */}
        <div className="flex flex-col items-center text-center">
          <PkBrandLogo
            className="animate-ring-beat h-20 w-20 rounded-2xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
            svgClassName="h-16 w-16"
          />
          <h1 className="font-display mt-3 text-2xl font-extrabold tracking-tight text-white">
            <span className="text-[#00FF66]">PK</span> All
          </h1>
          <p className="mt-1 font-handwriting text-lg leading-tight text-neutral-200">
            Hello welcome to <span className="text-[#00FF66]">PK All</span>
          </p>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-[#00FF66]/20 bg-[#050806] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
              setSuggestSignIn(false);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === 'register'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setSuggestSignIn(false);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === 'login'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            Sign In
          </button>
        </div>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => void handleGoogleAuth()}
            disabled={googleLoading || loading}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#747775]/40 bg-white px-4 py-2.5 text-xs font-semibold text-[#1F1F1F] shadow-sm transition-all duration-150 hover:bg-neutral-100 active:scale-[0.99] disabled:opacity-60"
          >
            <svg
              viewBox="0 0 48 48"
              className="h-4 w-4 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>
              {googleLoading
                ? 'Connecting to Google...'
                : mode === 'register'
                  ? 'Sign up with Google'
                  : 'Sign in with Google'}
            </span>
          </button>

          <div className="mt-3.5 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-widest text-neutral-500">
            <span className="h-px flex-1 bg-white/10" />
            <span>or</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-3.5 space-y-3.5">
          <div>
            <label htmlFor="pk-username" className="block text-xs font-medium text-neutral-300">
              {mode === 'login' ? 'Username or Email' : 'Username'}
            </label>
            <input
              id="pk-username"
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) {
                  setError('');
                  setSuggestSignIn(false);
                }
              }}
              placeholder={mode === 'login' ? 'Enter username or email' : 'Choose a username (2–32 chars)'}
              className="mt-1.5 w-full rounded-xl border border-[#00FF66]/25 bg-[#050806]/90 px-3.5 py-2 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
            />
          </div>

          <div>
            <label htmlFor="pk-password" className="block text-xs font-medium text-neutral-300">
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="pk-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder={mode === 'login' ? 'Enter your password' : 'Create a password (4+ chars)'}
                className="w-full rounded-xl border border-[#00FF66]/25 bg-[#050806]/90 px-3.5 py-2 pr-11 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-400 hover:text-[#00FF66]"
              >
                {showPassword ? <EyeSlash size={16} weight="duotone" /> : <Eye size={16} weight="duotone" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="pk-country" className="block text-xs font-medium text-neutral-300">
              Country &amp; Phone Code
            </label>
            <div className="relative mt-1.5">
              <select
                id="pk-country"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full appearance-none rounded-xl border border-[#00FF66]/25 bg-[#050806]/90 px-3.5 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name} ({c.dialCode})
                  </option>
                ))}
              </select>
              <GlobeHemisphereWest size={15} weight="duotone" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#00FF66]" />
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-400">
              {(() => {
                const billing = getCountryBilling(selectedCountry);
                const monthly = formatLocalPrice(0.35, selectedCountry, 500);
                return canWatchAgasobanuye(selectedCountry) ? (
                  <span className="text-[#00FF66]">
                    {selectedCountry.name} ({selectedCountry.dialCode}): Full unlocked access to Agasobanuyekeinnow · {billing.label} ({monthly}/mo).
                  </span>
                ) : (
                  <span>
                    Outside Rwanda &amp; Burundi ({selectedCountry.dialCode}): Agasobanuyekeinnow section is Gaussian-blurred · {billing.label} ({monthly}/mo).
                  </span>
                );
              })()}
            </p>
          </div>

          {mode === 'register' ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-[#050806]/70 p-2.5 text-[11px] text-neutral-300">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#00FF66]"
              />
              <span>
                I accept the PK All Terms and Conditions for streaming, Kein Lite messaging, and media storage.
              </span>
            </label>
          ) : null}

          {error ? (
            <div className="space-y-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-200">
              <div className="flex items-start gap-2">
                <ShieldWarning size={15} weight="duotone" className="mt-0.5 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
              {suggestSignIn ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setSuggestSignIn(false);
                  }}
                  className="w-full rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/15 py-1.5 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
                >
                  Switch to Sign In with &ldquo;{username.trim()}&rdquo;
                </button>
              ) : null}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00FF66] py-2.5 text-xs font-bold text-[#050806] transition-transform duration-150 hover:bg-[#00E676] active:scale-[0.99] disabled:opacity-60"
          >
            <UserCheck size={15} weight="bold" />
            {loading
              ? 'Verifying...'
              : mode === 'register'
                ? 'Create Account & Enter PK All'
                : 'Login to PK All'}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-neutral-400">
          <span>PK All Universal Platform</span>
          <div className="flex items-center gap-2">
            {onOpenQpk ? (
              <button
                type="button"
                onClick={onOpenQpk}
                className="rounded-lg border border-[#00FF66]/40 bg-[#00FF66]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#00FF66] transition-colors hover:bg-[#00FF66]/20"
              >
                Qpk
              </button>
            ) : null}
            <span className="text-[#00FF66]">2026 Edition</span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 pt-1">
          {[
            { name: 'WhatsApp', href: 'https://wa.me/', icon: WhatsAppLogo, color: 'text-[#25D366]' },
            { name: 'WhatsApp Channel', href: 'https://whatsapp.com/channel/0029VaPKAllChannel', icon: WhatsAppChannelLogo, color: 'text-[#00FF66]' },
            { name: 'Facebook', href: 'https://www.facebook.com/profile.php?id=61597677483722', icon: FacebookLogo, color: 'text-blue-400' },
            { name: 'X', href: 'https://x.com', icon: XLogo, color: 'text-neutral-200' },
            { name: 'Threads', href: 'https://threads.net', icon: ThreadsLogo, color: 'text-white' },
            { name: 'TikTok', href: 'https://tiktok.com', icon: TikTokLogo, color: 'text-pink-300' },
            { name: 'Instagram', href: 'https://instagram.com', icon: InstagramLogo, color: 'text-pink-400' },
            { name: 'YouTube', href: 'https://youtube.com', icon: YouTubeLogo, color: 'text-red-400' },
            { name: 'Telegram', href: 'https://t.me', icon: TelegramLogo, color: 'text-sky-400' },
          ].map((soc) => {
            const Icon = soc.icon;
            return (
              <a
                key={soc.name}
                href={soc.href}
                target="_blank"
                rel="noopener noreferrer"
                title={soc.name}
                aria-label={soc.name}
                className={`flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#050806]/80 transition-transform duration-150 hover:scale-110 hover:border-[#00FF66]/45 ${soc.color}`}
              >
                <Icon className="h-4 w-4" />
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
}
