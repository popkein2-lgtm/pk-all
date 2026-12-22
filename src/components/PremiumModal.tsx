import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle,
  ClipboardText,
  Clock,
  Copy,
  Image as ImageIcon,
  Lightning,
  PhoneCall,
  ShieldCheck,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { PREMIUM_PLANS } from '../data/seedData.ts';
import type { UserProfile } from '../types/pkall.ts';
import { apiFetch } from '../lib/api.ts';
import {
  PAYMENT_RECEIVER_DISPLAY,
  PAYMENT_RECEIVER_MASKED,
  PAYMENT_RECEIVER_PHONE,
  addCalendarMonths,
  buildRwandaMtnTelHref,
  buildRwandaMtnUssd,
  extractTransactionRef,
  formatExactTimestamp,
  formatLocalPrice,
  getCountryBilling,
  maskPhone,
} from '../utils/billing.ts';

interface PremiumModalProps {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onUpdatedUser: (user: UserProfile) => void;
}

const LAST_METHOD_STORAGE_KEY = 'pkall:last-pay-method';
const LAST_SENDER_STORAGE_KEY = 'pkall:last-pay-sender';
const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;

interface QuickPayOption {
  id: string;
  label: string;
  sublabel: string;
}

function getQuickPayOptions(countryCode: string, countryMethods: string[]): QuickPayOption[] {
  const code = countryCode.toUpperCase();
  if (code === 'RW') {
    return [
      { id: 'MTN MoMo Rwanda → 0783749045', label: 'MTN MoMo', sublabel: '*182*1*1*' },
      { id: 'Airtel Money → 0783749045', label: 'Airtel Money', sublabel: '0783749045' },
      { id: 'MoMoPay / Bank Transfer', label: 'Bank / MoMoPay', sublabel: 'Instant' },
    ];
  }

  const primary = countryMethods[0]
    ? [{ id: countryMethods[0], label: countryMethods[0].split('(')[0].trim().slice(0, 18), sublabel: 'Local' }]
    : [];

  return [
    ...primary,
    { id: `WorldRemit → ${PAYMENT_RECEIVER_DISPLAY}`, label: 'WorldRemit', sublabel: 'Instant' },
    { id: `Sendwave → ${PAYMENT_RECEIVER_DISPLAY}`, label: 'Sendwave', sublabel: '0% Fee' },
    { id: `Chipper Cash → ${PAYMENT_RECEIVER_DISPLAY}`, label: 'Chipper Cash', sublabel: 'Fast' },
    { id: `Remitly / LemFi → ${PAYMENT_RECEIVER_DISPLAY}`, label: 'Remitly', sublabel: 'Global' },
    { id: `Cross-Border MoMo → ${PAYMENT_RECEIVER_DISPLAY}`, label: 'Mobile Money', sublabel: 'Direct' },
  ].slice(0, 6);
}

export function PremiumModal({ open, user, onClose, onUpdatedUser }: PremiumModalProps) {
  const billing = getCountryBilling(user);
  const quickMethods = getQuickPayOptions(billing.code, billing.paymentMethods);
  const defaultSender =
    (typeof window !== 'undefined' ? window.localStorage.getItem(LAST_SENDER_STORAGE_KEY) : '') ||
    user.email ||
    user.displayName ||
    user.username;

  const [selectedPlanId, setSelectedPlanId] = useState(PREMIUM_PLANS[0].id);
  const [paymentMethod, setPaymentMethod] = useState(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(LAST_METHOD_STORAGE_KEY) : null;
    if (saved && quickMethods.some((m) => m.id === saved)) return saved;
    return quickMethods[0]?.id || 'Direct Transfer';
  });
  const [senderContact, setSenderContact] = useState(defaultSender);
  const [transactionRef, setTransactionRef] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [screenshotDims, setScreenshotDims] = useState('');
  const [copiedField, setCopiedField] = useState<'none' | 'number' | 'bundle'>('none');
  const [pasteNotice, setPasteNotice] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedReceipt, setCompletedReceipt] = useState<{
    receiptId: string;
    planLabel: string;
    amountFormatted: string;
    paymentMethod: string;
    senderContact: string;
    transactionRef: string;
    paidAtFormatted: string;
    expiresAtFormatted: string;
    screenshotUrl: string;
    screenshotName: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const nextMethods = getQuickPayOptions(billing.code, billing.paymentMethods);
    const savedMethod = window.localStorage.getItem(LAST_METHOD_STORAGE_KEY);
    setPaymentMethod(
      savedMethod && nextMethods.some((m) => m.id === savedMethod)
        ? savedMethod
        : nextMethods[0]?.id || 'Direct Transfer',
    );
    const savedSender = window.localStorage.getItem(LAST_SENDER_STORAGE_KEY);
    setSenderContact(savedSender || user.email || user.displayName || user.username);
    setTransactionRef('');
    setScreenshotDataUrl('');
    setScreenshotName('');
    setScreenshotDims('');
    setPasteNotice('');
    setError('');
    setCompletedReceipt(null);
    setNowMs(Date.now());

    // Live 1-second clock so users see the exact date, hour, minute & second
    const clockTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(clockTimer);
    };
  }, [open, billing.code]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const selectedPlan = PREMIUM_PLANS.find((p) => p.id === selectedPlanId) || PREMIUM_PLANS[0];
  const isActive = Boolean(user.premiumExpiresAt && user.premiumExpiresAt > nowMs);
  const formattedDue = formatLocalPrice(selectedPlan.priceUsd, user, selectedPlan.priceRwf);
  const rwandaUssd = buildRwandaMtnUssd(selectedPlan.priceRwf);
  const previewBaseMs =
    isActive && user.premiumExpiresAt ? user.premiumExpiresAt : nowMs;
  const previewExpiryMs = addCalendarMonths(previewBaseMs, selectedPlan.months);
  const isReady =
    transactionRef.trim().length >= 4 &&
    Boolean(screenshotDataUrl) &&
    !submitting;

  const handleCopy = async (text: string, field: 'number' | 'bundle') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField('none'), 1600);
    } catch {
      setCopiedField('none');
    }
  };

  const handleSelectMethod = (methodId: string) => {
    setPaymentMethod(methodId);
    try {
      window.localStorage.setItem(LAST_METHOD_STORAGE_KEY, methodId);
    } catch {
      // ignore storage errors
    }
  };

  const handleOneTapPaste = async () => {
    setError('');
    setPasteNotice('');
    try {
      const text = await navigator.clipboard.readText();
      const extracted = extractTransactionRef(text);
      if (!extracted) {
        setPasteNotice('Clipboard is empty — copy your SMS or receipt ID first.');
        return;
      }
      setTransactionRef(extracted);
      setPasteNotice(
        extracted !== text.trim()
          ? `Extracted ref ${extracted} from SMS!`
          : 'Reference pasted!',
      );
    } catch {
      refInputRef.current?.focus();
      setPasteNotice('Press Ctrl+V / long-press Paste inside the box.');
    }
  };

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload a valid image screenshot (PNG, JPG, WEBP, etc.).');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setError('Screenshot must be under 8 MB.');
      e.target.value = '';
      return;
    }

    // Read the raw original image file directly — zero cropping, zero distortion
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        setScreenshotDataUrl(reader.result);
        setScreenshotName(file.name || 'payment-screenshot.png');
        setScreenshotDims('');
      } else {
        setError('Could not read that screenshot file. Try another image.');
      }
    };
    reader.onerror = () => {
      setError('Could not read that screenshot file. Try another image.');
    };
    reader.readAsDataURL(file);
  };

  const clearScreenshot = () => {
    setScreenshotDataUrl('');
    setScreenshotName('');
    setScreenshotDims('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanSender = (senderContact.trim() || user.username).slice(0, 80);
    const cleanRef = extractTransactionRef(transactionRef);

    if (!screenshotDataUrl) {
      setError('Please upload your full payment screenshot picture (no crop) before confirming.');
      fileInputRef.current?.focus();
      return;
    }
    if (cleanRef.length < 4) {
      setError('Paste or type your payment transaction ID (4+ characters).');
      refInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      window.localStorage.setItem(LAST_METHOD_STORAGE_KEY, paymentMethod);
      window.localStorage.setItem(LAST_SENDER_STORAGE_KEY, cleanSender);
    } catch {
      // ignore storage errors
    }

    try {
      const res = await apiFetch<{
        user: UserProfile;
        receiptId?: string;
        paidAt: number;
        expiresAt: number;
        paidAtFormatted: string;
        expiresAtFormatted: string;
      }>('/api/subscription/activate', {
        method: 'POST',
        body: JSON.stringify({
          planId: selectedPlan.id,
          paymentMethod,
          paymentPhoneOrRef: `${cleanSender} | Ref: ${cleanRef}`,
          senderContact: cleanSender,
          transactionRef: cleanRef,
          receiverPhone: PAYMENT_RECEIVER_PHONE,
          screenshotDataUrl,
          screenshotName: screenshotName || 'payment-screenshot.png',
        }),
      });

      const paidAtStr = res.paidAtFormatted || formatExactTimestamp(res.paidAt || Date.now());
      const expiresAtStr =
        res.expiresAtFormatted ||
        formatExactTimestamp(
          res.expiresAt || addCalendarMonths(Date.now(), selectedPlan.months),
        );

      onUpdatedUser(res.user);
      setCompletedReceipt({
        receiptId: res.receiptId || '',
        planLabel: selectedPlan.label,
        amountFormatted: formattedDue,
        paymentMethod,
        senderContact: cleanSender,
        transactionRef: cleanRef,
        paidAtFormatted: paidAtStr,
        expiresAtFormatted: expiresAtStr,
        screenshotUrl: screenshotDataUrl,
        screenshotName: screenshotName || 'payment-screenshot.png',
      });
      setTransactionRef('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-4">
      <div className="max-h-[94vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#00FF66]/40 bg-[#0B110D] shadow-[0_0_50px_rgba(0,255,102,0.12)]">
        <div className="p-4 sm:p-5">
          {/* Express Header */}
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFCC00]/15 text-[#FFCC00] shadow-[0_0_16px_rgba(255,204,0,0.2)]">
                <Lightning size={22} weight="fill" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display truncate text-base font-extrabold text-white">
                  10s Express Pay
                </h2>
                <p className="truncate text-[11px] text-neutral-400">
                  {user.flag} {user.countryName} · {billing.currency} · Remove Watermark + 200 MB Storage
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setCompletedReceipt(null);
                onClose();
              }}
              aria-label="Close express pay"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <X size={17} weight="bold" />
            </button>
          </div>

          {/* Live Exact Date/Hour/Minute/Second Bar */}
          {!completedReceipt ? (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-[10px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-400">
                <Clock size={13} weight="duotone" className="text-[#00FF66]" />
                <span>Live Payment Time</span>
              </span>
              <span className="font-mono-tabular font-bold text-[#00FF66]">
                {formatExactTimestamp(nowMs)}
              </span>
            </div>
          ) : null}

          {/* Active Subscription Status with exact timestamps + uncropped proof */}
          {isActive && user.premiumExpiresAt && !completedReceipt ? (
            <div className="mt-3 space-y-2 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 p-3 text-[11px] text-[#00FF66]">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle size={16} weight="duotone" className="shrink-0" />
                <span className="truncate">Watermark Removed · {user.premiumPlanLabel}</span>
              </div>
              <div className="grid grid-cols-1 gap-1 font-mono-tabular text-[10px] text-neutral-200">
                {user.premiumPaidAt ? (
                  <div>
                    Paid At: <strong className="text-white">{formatExactTimestamp(user.premiumPaidAt)}</strong>
                  </div>
                ) : null}
                <div>
                  Auto-Watermark Returns:{' '}
                  <strong className="text-[#FFCC00]">{formatExactTimestamp(user.premiumExpiresAt)}</strong>
                </div>
              </div>
              {user.premiumScreenshotUrl ? (
                <div className="overflow-hidden rounded-lg border border-white/15 bg-black p-1">
                  <img
                    src={user.premiumScreenshotUrl}
                    alt="Uploaded payment proof"
                    className="max-h-28 w-full object-contain"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {completedReceipt ? (
            <div className="mt-4 space-y-3.5 rounded-2xl border border-[#00FF66]/45 bg-[#050806] p-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#00FF66]/15 text-[#00FF66]">
                <CheckCircle size={30} weight="duotone" />
              </div>
              <div>
                <h3 className="font-display text-base font-extrabold text-white">
                  Watermark Removed Automatically!
                </h3>
                <p className="mt-0.5 text-[11px] text-neutral-400">
                  Saved with exact date, hour, minute &amp; second plus your full uncropped screenshot.
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-white/10 bg-[#0B110D] p-3 text-left text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Plan</span>
                  <span className="font-bold text-white">{completedReceipt.planLabel}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Amount</span>
                  <span className="font-mono-tabular font-extrabold text-[#00FF66]">
                    {completedReceipt.amountFormatted}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Receiver Phone</span>
                  <span className="font-mono-tabular font-semibold text-white">
                    {maskPhone(PAYMENT_RECEIVER_PHONE)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Paid At</span>
                  <span className="font-mono-tabular font-bold text-[#00FF66]">
                    {completedReceipt.paidAtFormatted}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Auto-Restore</span>
                  <span className="font-mono-tabular font-bold text-[#FFCC00]">
                    {completedReceipt.expiresAtFormatted}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Ref</span>
                  <span className="font-mono-tabular font-semibold text-white">
                    {completedReceipt.transactionRef}
                  </span>
                </div>
              </div>

              {/* Full Uncropped Screenshot Proof */}
              <div className="space-y-1 rounded-xl border border-white/15 bg-black p-2 text-left">
                <p className="text-[10px] font-semibold text-neutral-400">
                  Uploaded Screenshot (Full Uncropped) · {completedReceipt.screenshotName}
                </p>
                <img
                  src={completedReceipt.screenshotUrl}
                  alt="Payment screenshot receipt"
                  className="max-h-60 w-full rounded-lg bg-black object-contain"
                />
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 p-3 text-left text-[11px] text-neutral-100">
                <ShieldCheck size={18} weight="duotone" className="mt-0.5 shrink-0 text-[#00FF66]" />
                <div>
                  <p className="font-bold text-[#00FF66]">Sent Automatically for Verification</p>
                  <p className="mt-0.5 text-[10px] text-neutral-300">
                    Your receipt and full screenshot were delivered directly to PK All support for instant confirmation. No extra message needed.
                    {completedReceipt.receiptId ? ` (ID: ${completedReceipt.receiptId.slice(0, 14)})` : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setCompletedReceipt(null);
                  onClose();
                }}
                className="w-full rounded-xl border border-white/15 bg-[#0B110D] py-2.5 text-xs font-bold text-white hover:border-[#00FF66]/45"
              >
                Watch Without Watermark
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitPayment} className="mt-3 space-y-3">
              {/* Step 1: Compact Plan Strip */}
              <div className="grid grid-cols-3 gap-1.5">
                {PREMIUM_PLANS.map((plan) => {
                  const active = plan.id === selectedPlanId;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#00FF66] bg-[#00FF66]/15 text-white'
                          : 'border-white/10 bg-[#050806] text-neutral-300 hover:border-white/25'
                      }`}
                    >
                      <span className="text-[10px] font-semibold text-neutral-400">
                        {plan.label}
                      </span>
                      <span className="font-mono-tabular text-xs font-extrabold text-[#00FF66]">
                        {formatLocalPrice(plan.priceUsd, user, plan.priceRwf)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-[10px] text-neutral-300">
                <div className="flex justify-between gap-2">
                  <span className="text-neutral-400">Auto-Watermark Removed</span>
                  <span className="font-mono-tabular font-bold text-[#00FF66]">
                    {formatExactTimestamp(nowMs)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between gap-2">
                  <span className="text-neutral-400">Auto-Returns ({selectedPlan.label})</span>
                  <span className="font-mono-tabular font-bold text-[#FFCC00]">
                    {formatExactTimestamp(previewExpiryMs)}
                  </span>
                </div>
              </div>

              {/* Step 2: Official Receiver Phone (+250 783 749 045) */}
              <div className="space-y-2.5 rounded-2xl border border-[#00FF66]/35 bg-[#07150D] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#00FF66]">
                      1 · Receiver Phone · Send {formattedDue}
                    </p>
                    <p className="font-mono-tabular text-base font-extrabold tracking-wide text-white">
                      {PAYMENT_RECEIVER_DISPLAY}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(PAYMENT_RECEIVER_PHONE, 'number')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-2.5 py-2 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                  >
                    {copiedField === 'number' ? (
                      <Check size={14} weight="bold" />
                    ) : (
                      <Copy size={14} weight="duotone" />
                    )}
                    <span>{copiedField === 'number' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {billing.code === 'RW' ? (
                  <a
                    href={buildRwandaMtnTelHref(selectedPlan.priceRwf)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FFCC00] py-2.5 text-xs font-extrabold text-black transition-colors hover:bg-[#FFD633]"
                  >
                    <PhoneCall size={15} weight="fill" />
                    <span className="font-mono-tabular">
                      1-Tap Pay · Dial {rwandaUssd}
                    </span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        `${PAYMENT_RECEIVER_PHONE} (${selectedPlan.priceRwf} RWF / ${formattedDue})`,
                        'bundle',
                      )
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#FFCC00] py-2 text-[11px] font-extrabold text-black transition-colors hover:bg-[#FFD633]"
                  >
                    {copiedField === 'bundle' ? (
                      <Check size={14} weight="bold" />
                    ) : (
                      <Copy size={14} weight="bold" />
                    )}
                    <span>
                      {copiedField === 'bundle'
                        ? 'Copied Number & Amount!'
                        : `1-Tap Copy ${PAYMENT_RECEIVER_PHONE} · ${selectedPlan.priceRwf.toLocaleString()} RWF`}
                    </span>
                  </button>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  {quickMethods.map((option) => {
                    const active = paymentMethod === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => handleSelectMethod(option.id)}
                        className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                          active
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-white'
                            : 'border-white/10 bg-[#050806] text-neutral-300 hover:border-white/25'
                        }`}
                      >
                        <p className="truncate text-[10px] font-bold">{option.label}</p>
                        <p className="truncate text-[9px] text-neutral-400">{option.sublabel}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: REQUIRED Uncropped Payment Screenshot Upload */}
              <div className="space-y-2 rounded-2xl border border-white/15 bg-[#050806] p-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white">
                    <ImageIcon size={14} weight="duotone" className="text-[#00FF66]" />
                    <span>2 · Upload Payment Screenshot (No Crop) *</span>
                  </label>
                  {screenshotDataUrl ? (
                    <button
                      type="button"
                      onClick={clearScreenshot}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2 py-0.5 text-[10px] font-bold text-red-300 hover:bg-red-500/20"
                    >
                      <Trash size={11} weight="bold" />
                      <span>Remove</span>
                    </button>
                  ) : null}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleScreenshotChange}
                  className="hidden"
                />

                {screenshotDataUrl ? (
                  <div className="space-y-2">
                    <div className="overflow-hidden rounded-xl border border-[#00FF66]/45 bg-black p-1.5">
                      <img
                        src={screenshotDataUrl}
                        alt="Full uncropped payment screenshot preview"
                        onLoad={(e) => {
                          const img = e.currentTarget;
                          setScreenshotDims(`${img.naturalWidth}×${img.naturalHeight}px`);
                        }}
                        className="max-h-64 w-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                      <span className="truncate font-medium text-[#00FF66]">
                        {screenshotName} {screenshotDims ? `· ${screenshotDims} (full, uncropped)` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="shrink-0 font-bold text-white underline hover:text-[#00FF66]"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#00FF66]/45 bg-[#07150D]/70 px-3 py-4 text-center transition-colors hover:border-[#00FF66] hover:bg-[#00FF66]/10"
                  >
                    <UploadSimple size={22} weight="duotone" className="text-[#00FF66]" />
                    <span className="text-xs font-bold text-white">
                      Tap to Upload Full Screenshot Pic
                    </span>
                    <span className="text-[10px] text-neutral-400">
                      Original full image saved with zero cropping (PNG, JPG, WEBP)
                    </span>
                  </button>
                )}
              </div>

              {/* Step 4: Transaction ID (1-Tap Paste) + Pre-filled Sender */}
              <div className="space-y-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-neutral-200">
                      3 · Paste SMS or Transaction ID *
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleOneTapPaste()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#00FF66]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#00FF66] hover:bg-[#00FF66]/25"
                    >
                      <ClipboardText size={12} weight="duotone" />
                      <span>1-Tap Paste</span>
                    </button>
                  </div>
                  <input
                    ref={refInputRef}
                    type="text"
                    required
                    value={transactionRef}
                    onChange={(e) => {
                      const next = e.target.value;
                      setTransactionRef(next.length > 26 ? extractTransactionRef(next) : next);
                      if (pasteNotice) setPasteNotice('');
                    }}
                    placeholder="Paste SMS or Ref (e.g. MP241219...)"
                    className="mt-1 w-full rounded-xl border border-[#00FF66]/35 bg-[#050806] px-3 py-2.5 font-mono-tabular text-sm text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
                  />
                  {pasteNotice ? (
                    <p className="mt-1 text-[10px] font-semibold text-[#00FF66]">{pasteNotice}</p>
                  ) : null}
                </div>

                <div>
                  <label className="text-[10px] font-medium text-neutral-400">
                    Sender (auto-filled, edit if different)
                  </label>
                  <input
                    type="text"
                    value={senderContact}
                    onChange={(e) => setSenderContact(e.target.value)}
                    placeholder={billing.accountPlaceholder}
                    className="mt-0.5 w-full rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>

              {error ? (
                <p className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold transition-all disabled:opacity-60 ${
                  isReady
                    ? 'bg-[#00FF66] text-[#050806] shadow-[0_0_24px_rgba(0,255,102,0.35)] hover:brightness-110'
                    : 'bg-[#00FF66]/80 text-[#050806] hover:bg-[#00FF66]'
                }`}
              >
                <Lightning size={17} weight="fill" />
                <span>
                  {submitting
                    ? 'Removing Watermark...'
                    : `Pay ${formattedDue} & Remove Watermark`}
                </span>
              </button>

              <p className="text-center text-[10px] text-neutral-500">
                Receiver: {PAYMENT_RECEIVER_MASKED} · Exact timestamp (date, h:m:s) recorded automatically
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
