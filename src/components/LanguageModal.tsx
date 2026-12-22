import { Check, Translate, X } from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import type { LanguageCode } from '../types/pkall.ts';

interface LanguageModalProps {
  open: boolean;
  currentLang: LanguageCode;
  onSelect: (lang: LanguageCode) => void;
  onClose: () => void;
}

const LANG_ORDER: LanguageCode[] = ['rw', 'fr', 'en'];

export function LanguageModal({
  open,
  currentLang,
  onSelect,
  onClose,
}: LanguageModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Select PK All Language"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
    >
      <div className="w-full max-w-md rounded-3xl border border-[#00FF66]/35 bg-[#0B110D] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#00FF66]/15 text-[#00FF66]">
              <Translate size={20} weight="duotone" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Hitamo Ururimi · Language
              </h2>
              <p className="text-[11px] text-neutral-400">
                Kinyarwanda, Français, or English
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close language modal"
            className="rounded-xl p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {LANG_ORDER.map((code) => {
            const info = I18N[code];
            const active = currentLang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => {
                  onSelect(code);
                  onClose();
                }}
                className={`flex w-full items-center justify-between rounded-2xl border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-[#00FF66] bg-[#00FF66]/15'
                    : 'border-white/10 bg-[#050806] hover:border-[#00FF66]/45'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{info.flag}</span>
                  <div>
                    <p className="text-sm font-bold text-white">
                      {info.name} ({info.code})
                    </p>
                    <p className="text-xs text-neutral-400">{info.tagline}</p>
                  </div>
                </div>
                {active ? (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#00FF66] text-[#050806]">
                    <Check size={15} weight="bold" />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
