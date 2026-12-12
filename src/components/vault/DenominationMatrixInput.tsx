import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  CoinPackConfigMap,
  DenominationCounts,
  VaultBookType,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  computePackBreakdown,
  DEFAULT_COIN_PACK_CONFIG,
  formatLkr,
  formatPieces,
  getDenominationsForBook,
  isCoinDenominationForBook,
} from '../../utils/vaultMath';

interface DenominationMatrixInputProps {
  bookType: VaultBookType;
  counts: DenominationCounts;
  onChange: (nextCounts: DenominationCounts) => void;
  disabled?: boolean;
  expectedCounts?: DenominationCounts;
  coinPackConfig?: CoinPackConfigMap;
  onCoinPackConfigChange?: (nextConfig: CoinPackConfigMap) => void;
  onValidationChange?: (hasInvalidValues: boolean) => void;
}

function sanitizeCurrencyDigits(raw: string): string {
  const cleaned = raw.replace(/,/g, '').trim().replace(/\.0+$/, '').replace(/[^\d]/g, '');
  if (!cleaned) return '';
  // Strip redundant leading zeros unless the string is just "0"
  const normalized = cleaned.replace(/^0+(?=\d)/, '');
  return normalized === '0' ? '' : normalized;
}

function formatWithCommas(digits: string): string {
  if (!digits) return '';
  const num = Number(digits);
  if (!Number.isFinite(num)) return digits;
  return num.toLocaleString('en-US');
}

export const DenominationMatrixInput: React.FC<DenominationMatrixInputProps> = ({
  bookType,
  counts,
  onChange,
  disabled = false,
  expectedCounts,
  coinPackConfig = DEFAULT_COIN_PACK_CONFIG,
  onCoinPackConfigChange,
  onValidationChange,
}) => {
  const denominations = getDenominationsForBook(bookType);
  const [showCoinSettings, setShowCoinSettings] = useState(false);
  const [localCoinConfig, setLocalCoinConfig] = useState<CoinPackConfigMap>(coinPackConfig);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const [valueDrafts, setValueDrafts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const d of getDenominationsForBook(bookType)) {
      const k = String(d);
      const q = Math.max(0, Math.floor(Number(counts[k] ?? 0)));
      init[k] = q > 0 ? String(q * d) : '';
    }
    return init;
  });

  const lastEmittedCountsRef = useRef<Record<string, number>>({});
  const lastBookTypeRef = useRef<VaultBookType>(bookType);

  const activeCoinConfig = onCoinPackConfigChange ? coinPackConfig : localCoinConfig;
  const hasCoinDenoms = useMemo(
    () => denominations.some((d) => isCoinDenominationForBook(bookType, d)),
    [bookType, denominations]
  );

  // Sync drafts whenever bookType changes or parent updates counts externally (e.g. Zero All, Match Expected, Firestore load)
  useEffect(() => {
    const bookChanged = lastBookTypeRef.current !== bookType;
    if (bookChanged) {
      lastBookTypeRef.current = bookType;
      lastEmittedCountsRef.current = {};
      const next: Record<string, string> = {};
      for (const d of denominations) {
        const k = String(d);
        const q = Math.max(0, Math.floor(Number(counts[k] ?? 0)));
        next[k] = q > 0 ? String(q * d) : '';
        lastEmittedCountsRef.current[k] = q;
      }
      setValueDrafts(next);
      return;
    }

    setValueDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const d of denominations) {
        const k = String(d);
        const propQty = Math.max(0, Math.floor(Number(counts[k] ?? 0)));
        const lastEmitted = lastEmittedCountsRef.current[k];

        if (lastEmitted === undefined || propQty !== lastEmitted) {
          const propStr = propQty > 0 ? String(propQty * d) : '';
          if (next[k] !== propStr) {
            next[k] = propStr;
            changed = true;
          }
          lastEmittedCountsRef.current[k] = propQty;
        }
      }
      return changed ? next : prev;
    });
  }, [bookType, counts, denominations]);

  const rowErrors = useMemo(() => {
    const errors: Record<string, { remainder: number; enteredValue: number } | null> = {};
    for (const d of denominations) {
      const k = String(d);
      const draftStr = valueDrafts[k] || '';
      if (!draftStr) {
        errors[k] = null;
        continue;
      }
      const enteredValue = Number(draftStr);
      if (!Number.isFinite(enteredValue) || enteredValue < 0) {
        errors[k] = { remainder: 0, enteredValue: 0 };
        continue;
      }
      const remainder = enteredValue % d;
      errors[k] = remainder !== 0 ? { remainder, enteredValue } : null;
    }
    return errors;
  }, [denominations, valueDrafts]);

  const hasInvalidValues = useMemo(
    () => Object.values(rowErrors).some((err) => err !== null),
    [rowErrors]
  );

  useEffect(() => {
    onValidationChange?.(hasInvalidValues);
  }, [hasInvalidValues, onValidationChange]);

  const updateCoinMultiplier = (
    denomKey: string,
    field: 'bagSize' | 'rollSize',
    value: number
  ) => {
    const safeVal = Math.max(1, Math.floor(Number(value) || 1));
    const current = activeCoinConfig[denomKey] || { bagSize: 500, rollSize: 50 };
    const nextConfig: CoinPackConfigMap = {
      ...activeCoinConfig,
      [denomKey]: {
        ...current,
        [field]: safeVal,
      },
    };
    if (onCoinPackConfigChange) {
      onCoinPackConfigChange(nextConfig);
    } else {
      setLocalCoinConfig(nextConfig);
    }
  };

  const handleValueInput = (denom: number, rawVal: string) => {
    const key = String(denom);
    const digits = sanitizeCurrencyDigits(rawVal);

    setValueDrafts((prev) => ({
      ...prev,
      [key]: digits,
    }));

    if (!digits) {
      lastEmittedCountsRef.current[key] = 0;
      onChange({
        ...counts,
        [key]: 0,
      });
      return;
    }

    const enteredValue = Number(digits);
    if (Number.isFinite(enteredValue) && enteredValue >= 0 && enteredValue % denom === 0) {
      const pieces = Math.floor(enteredValue / denom);
      lastEmittedCountsRef.current[key] = pieces;
      onChange({
        ...counts,
        [key]: pieces,
      });
    } else {
      lastEmittedCountsRef.current[key] = 0;
      onChange({
        ...counts,
        [key]: 0,
      });
    }
  };

  const handleClearBook = () => {
    const emptyCounts: DenominationCounts = {};
    const emptyDrafts: Record<string, string> = {};
    for (const d of denominations) {
      const k = String(d);
      emptyCounts[k] = 0;
      emptyDrafts[k] = '';
      lastEmittedCountsRef.current[k] = 0;
    }
    setValueDrafts(emptyDrafts);
    onChange(emptyCounts);
  };

  const grandTotalLkr = calculateBookTotalLkr(bookType, counts);
  const grandTotalPieces = denominations.reduce(
    (sum, d) => sum + Math.max(0, Math.floor(Number(counts[String(d)] ?? 0))),
    0
  );

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header summary bar */}
      <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Total Value:{' '}
            <strong className="font-mono tabular-nums text-teal-700 dark:text-teal-400 text-sm">
              {formatLkr(grandTotalLkr)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Generated Pieces:{' '}
            <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
              {formatPieces(grandTotalPieces)}
            </strong>
          </span>
          <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
            (Enter LKR value — Bundles, Packets &amp; Notes auto-calculate)
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!disabled && hasCoinDenoms && (
            <button
              type="button"
              onClick={() => setShowCoinSettings((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition cursor-pointer whitespace-nowrap ${
                showCoinSettings
                  ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Coin Bag/Roll Sizes</span>
            </button>
          )}

          {!disabled && (
            <button
              type="button"
              onClick={handleClearBook}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Zero All</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Coin Bag/Roll Size Configuration */}
      {showCoinSettings && !disabled && hasCoinDenoms && (
        <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            Coin Packaging Multipliers (used to auto-calculate Bags &amp; Rolls from entered LKR value)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
            {denominations
              .filter((d) => isCoinDenominationForBook(bookType, d))
              .map((d) => {
                const k = String(d);
                const mult = activeCoinConfig[k] || { bagSize: 500, rollSize: 50 };
                return (
                  <div
                    key={k}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5"
                  >
                    <div className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                      Rs. {d} Coin
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="block text-[10px] text-slate-500">Bag Pcs</label>
                        <input
                          type="number"
                          min={1}
                          value={mult.bagSize}
                          onChange={(e) =>
                            updateCoinMultiplier(k, 'bagSize', Number(e.target.value))
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-right rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Roll Pcs</label>
                        <input
                          type="number"
                          min={1}
                          value={mult.rollSize}
                          onChange={(e) =>
                            updateCoinMultiplier(k, 'rollSize', Number(e.target.value))
                          }
                          className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-right rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Desktop Column Header */}
      <div className="hidden md:grid md:grid-cols-12 gap-3 px-4 py-2 bg-slate-50/40 dark:bg-slate-950/30 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
        <div className="md:col-span-2">Denomination</div>
        <div className="md:col-span-4">Enter Value (LKR)</div>
        <div className="md:col-span-4">Auto-Generated Breakdown</div>
        <div className="md:col-span-2 text-right">
          {expectedCounts ? 'Notes / Exp & Var' : 'Total Pieces'}
        </div>
      </div>

      {/* Responsive Denomination Rows */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {denominations.map((denom) => {
          const key = String(denom);
          const isCoin = isCoinDenominationForBook(bookType, denom);
          const qty = Math.max(0, Math.floor(Number(counts[key] ?? 0)));
          const mult = activeCoinConfig[key] || { bagSize: 500, rollSize: 50 };
          const breakdown = computePackBreakdown(qty, isCoin, mult.bagSize, mult.rollSize);

          const draftStr = valueDrafts[key] || '';
          const displayInputValue =
            focusedKey === key ? draftStr : formatWithCommas(draftStr);
          const rowError = rowErrors[key];

          const expectedQty = expectedCounts ? Number(expectedCounts[key] ?? 0) : null;
          const expectedLkr = expectedQty !== null ? expectedQty * denom : null;
          const varianceQty = expectedQty !== null ? qty - expectedQty : null;
          const varianceLkr = varianceQty !== null ? varianceQty * denom : null;

          return (
            <div
              key={key}
              className={`p-3 sm:px-4 sm:py-3 ${
                rowError ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
              }`}
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                {/* Denomination label */}
                <div className="md:col-span-2 flex items-center justify-between md:block">
                  <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    Rs. {denom.toLocaleString('en-US')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isCoin ? 'Coin' : 'Note'}
                  </div>
                </div>

                {/* Primary Value (LKR) Input */}
                <div className="md:col-span-4">
                  <label
                    className="block md:hidden text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                    htmlFor={`denom-val-${bookType}-${key}`}
                  >
                    Enter Value (LKR)
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-mono font-semibold text-slate-400 dark:text-slate-500">
                      LKR
                    </span>
                    <input
                      id={`denom-val-${bookType}-${key}`}
                      type="text"
                      inputMode="numeric"
                      disabled={disabled}
                      value={displayInputValue}
                      placeholder="0"
                      onFocus={() => setFocusedKey(key)}
                      onBlur={() => setFocusedKey((curr) => (curr === key ? null : curr))}
                      onChange={(e) => handleValueInput(denom, e.target.value)}
                      className={`w-full min-h-[44px] pl-11 pr-3 py-2 text-sm font-mono tabular-nums text-right rounded-lg border bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 focus:outline-none focus:ring-2 ${
                        rowError
                          ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500 text-rose-700 dark:text-rose-300'
                          : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                      }`}
                    />
                  </div>
                  {rowError && (
                    <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Must be a multiple of Rs. {denom.toLocaleString('en-US')} (Rem: Rs.{' '}
                        {rowError.remainder.toLocaleString('en-US')})
                      </span>
                    </div>
                  )}
                </div>

                {/* Auto-Generated Bundles, Packets & Notes (or Bags, Rolls & Coins) */}
                <div className="md:col-span-4">
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {breakdown.majorLabel} (×{breakdown.majorSize.toLocaleString()})
                      </div>
                      <div
                        className={`text-sm font-bold font-mono tabular-nums ${
                          breakdown.majorCount > 0
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-slate-400 dark:text-slate-600'
                        }`}
                      >
                        {formatPieces(breakdown.majorCount)}
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {breakdown.minorLabel} (×{breakdown.minorSize.toLocaleString()})
                      </div>
                      <div
                        className={`text-sm font-bold font-mono tabular-nums ${
                          breakdown.minorCount > 0
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-400 dark:text-slate-600'
                        }`}
                      >
                        {formatPieces(breakdown.minorCount)}
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {breakdown.looseLabel}
                      </div>
                      <div
                        className={`text-sm font-bold font-mono tabular-nums ${
                          breakdown.looseCount > 0
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-400 dark:text-slate-600'
                        }`}
                      >
                        {formatPieces(breakdown.looseCount)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Total Pieces & Optional Expected / Variance */}
                <div className="md:col-span-2 flex flex-wrap items-center justify-between md:flex-col md:items-end md:justify-center gap-1 text-right">
                  <div className="text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {formatPieces(qty)} {isCoin ? 'coins' : 'notes'}
                  </div>

                  {expectedQty !== null && expectedLkr !== null && varianceLkr !== null ? (
                    <div className="text-right space-y-0.5">
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Exp: {formatLkr(expectedLkr, false)} ({formatPieces(expectedQty)})
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums font-semibold ${
                          varianceLkr === 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : varianceLkr > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        Var:{' '}
                        {varianceLkr > 0
                          ? `+${formatLkr(varianceLkr, false)}`
                          : formatLkr(varianceLkr, false)}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatLkr(qty * denom)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
