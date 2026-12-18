import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert, X } from 'lucide-react';

export type ConfirmDialogTone = 'primary' | 'indigo' | 'emerald' | 'amber' | 'danger';

export interface ConfirmDialogDetail {
  label: string;
  value: string;
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmDialogTone;
  details?: ConfirmDialogDetail[];
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  inputMinLength?: number;
  initialInputValue?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (inputValue: string) => void | Promise<void>;
}

const TONE_STYLES: Record<
  ConfirmDialogTone,
  {
    badgeBg: string;
    badgeText: string;
    confirmBtn: string;
    Icon: typeof HelpCircle;
  }
> = {
  primary: {
    badgeBg: 'bg-slate-100 dark:bg-slate-800',
    badgeText: 'text-slate-700 dark:text-slate-200',
    confirmBtn: 'bg-[#0F172A] dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white',
    Icon: HelpCircle,
  },
  indigo: {
    badgeBg: 'bg-indigo-100 dark:bg-indigo-950',
    badgeText: 'text-indigo-700 dark:text-indigo-300',
    confirmBtn: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    Icon: CheckCircle2,
  },
  emerald: {
    badgeBg: 'bg-emerald-100 dark:bg-emerald-950',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    confirmBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    Icon: CheckCircle2,
  },
  amber: {
    badgeBg: 'bg-amber-100 dark:bg-amber-950',
    badgeText: 'text-amber-700 dark:text-amber-300',
    confirmBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
    Icon: AlertTriangle,
  },
  danger: {
    badgeBg: 'bg-rose-100 dark:bg-rose-950',
    badgeText: 'text-rose-700 dark:text-rose-300',
    confirmBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
    Icon: ShieldAlert,
  },
};

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  details,
  inputLabel,
  inputPlaceholder,
  inputRequired = false,
  inputMinLength = 0,
  initialInputValue = '',
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const [inputValue, setInputValue] = useState(initialInputValue);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setInputValue(initialInputValue);
      setValidationError(null);
    }
  }, [open, initialInputValue, title]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const style = TONE_STYLES[tone];
  const Icon = style.Icon;

  const handleConfirmClick = () => {
    if (busy) return;
    const trimmed = inputValue.trim();
    if (inputLabel && inputRequired && !trimmed) {
      setValidationError(`${inputLabel} is required.`);
      return;
    }
    if (inputLabel && inputMinLength > 0 && trimmed.length > 0 && trimmed.length < inputMinLength) {
      setValidationError(`Please enter at least ${inputMinLength} characters.`);
      return;
    }
    if (inputLabel && inputRequired && inputMinLength > 0 && trimmed.length < inputMinLength) {
      setValidationError(`Please enter at least ${inputMinLength} characters.`);
      return;
    }
    setValidationError(null);
    void onConfirm(inputValue);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`w-9 h-9 rounded-xl ${style.badgeBg} ${style.badgeText} flex items-center justify-center shrink-0 mt-0.5`}>
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <h3 id="confirm-dialog-title" className="text-sm font-bold text-slate-900 dark:text-white">
                {title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            aria-label="Close confirmation dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {details && details.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 divide-y divide-slate-200 dark:divide-slate-800">
              {details.map((item, idx) => (
                <div key={`${item.label}-${idx}`} className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">{item.label}</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 text-right break-all">{item.value}</span>
                </div>
              ))}
            </div>
          )}

          {inputLabel && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                {inputLabel}
                {inputRequired && <span className="text-rose-600 ml-1">*</span>}
              </label>
              <textarea
                rows={2}
                value={inputValue}
                disabled={busy}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={inputPlaceholder || 'Enter details...'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-indigo-500/30 resize-none"
              />
              {validationError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400 mt-1">{validationError}</p>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirmClick}
            className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition-colors cursor-pointer ${style.confirmBtn}`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
