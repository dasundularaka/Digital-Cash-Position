import React, { useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import {
  CoinPackConfigMap,
  DenominationCounts,
  VaultBookType,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  DEFAULT_COIN_PACK_CONFIG,
  formatLkr,
  formatPieces,
  getDenominationsForBook,
  isCoinDenominationForBook,
} from '../../utils/vaultMath';

interface QuickCountState {
  bundlesOrBags: number;
  packetsOrRolls: number;
  loose: number;
}

interface DenominationMatrixInputProps {
  bookType: VaultBookType;
  counts: DenominationCounts;
  onChange: (nextCounts: DenominationCounts) => void;
  disabled?: boolean;
  expectedCounts?: DenominationCounts;
  coinPackConfig?: CoinPackConfigMap;
  onCoinPackConfigChange?: (nextConfig: CoinPackConfigMap) => void;
}

export const DenominationMatrixInput: React.FC<DenominationMatrixInputProps> = ({
  bookType,
  counts,
  onChange,
  disabled = false,
  expectedCounts,
  coinPackConfig = DEFAULT_COIN_PACK_CONFIG,
  onCoinPackConfigChange,
}) => {
  const denominations = getDenominationsForBook(bookType);
  const [expandedDenoms, setExpandedDenoms] = useState<Record<string, boolean>>({});
  const [quickDrafts, setQuickDrafts] = useState<Record<string, QuickCountState>>({});
  const [localCoinConfig, setLocalCoinConfig] = useState<CoinPackConfigMap>(coinPackConfig);

  const activeCoinConfig = onCoinPackConfigChange ? coinPackConfig : localCoinConfig;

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

    // Recompute pieces for this denomination if quick draft exists
    const draft = quickDrafts[denomKey];
    if (draft) {
      const updatedMult = nextConfig[denomKey];
      const total =
        draft.bundlesOrBags * updatedMult.bagSize +
        draft.packetsOrRolls * updatedMult.rollSize +
        draft.loose;
      onChange({
        ...counts,
        [denomKey]: total,
      });
    }
  };

  const toggleHelper = (denomKey: string, isCoin: boolean) => {
    const nextOpen = !expandedDenoms[denomKey];
    setExpandedDenoms((prev) => ({ ...prev, [denomKey]: nextOpen }));

    if (nextOpen && !quickDrafts[denomKey]) {
      const existingQty = Math.max(0, Math.floor(Number(counts[denomKey] ?? 0)));
      const majorMult = isCoin ? activeCoinConfig[denomKey]?.bagSize || 500 : 1000;
      const minorMult = isCoin ? activeCoinConfig[denomKey]?.rollSize || 50 : 100;
      const major = Math.floor(existingQty / majorMult);
      const rem1 = existingQty % majorMult;
      const minor = Math.floor(rem1 / minorMult);
      const loose = rem1 % minorMult;
      setQuickDrafts((prev) => ({
        ...prev,
        [denomKey]: { bundlesOrBags: major, packetsOrRolls: minor, loose },
      }));
    }
  };

  const handleQuickInput = (
    denomKey: string,
    isCoin: boolean,
    field: keyof QuickCountState,
    rawVal: string
  ) => {
    const val = Math.max(0, Math.floor(Number(rawVal) || 0));
    const current = quickDrafts[denomKey] || { bundlesOrBags: 0, packetsOrRolls: 0, loose: 0 };
    const updated: QuickCountState = { ...current, [field]: val };
    setQuickDrafts((prev) => ({ ...prev, [denomKey]: updated }));

    const majorMult = isCoin ? activeCoinConfig[denomKey]?.bagSize || 500 : 1000;
    const minorMult = isCoin ? activeCoinConfig[denomKey]?.rollSize || 50 : 100;
    const totalPieces =
      updated.bundlesOrBags * majorMult + updated.packetsOrRolls * minorMult + updated.loose;

    onChange({
      ...counts,
      [denomKey]: totalPieces,
    });
  };

  const handleDirectInput = (denomKey: string, rawVal: string) => {
    const qty = Math.max(0, Math.floor(Number(rawVal) || 0));
    onChange({
      ...counts,
      [denomKey]: qty,
    });
  };

  const handleClearBook = () => {
    const empty: DenominationCounts = {};
    for (const d of denominations) empty[String(d)] = 0;
    setQuickDrafts({});
    onChange(empty);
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
        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Pieces:{' '}
            <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
              {formatPieces(grandTotalPieces)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Total Value:{' '}
            <strong className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
              {formatLkr(grandTotalLkr)}
            </strong>
          </span>
        </div>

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

      {/* Responsive Denomination Rows */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {denominations.map((denom) => {
          const key = String(denom);
          const isCoin = isCoinDenominationForBook(bookType, denom);
          const qty = Math.max(0, Math.floor(Number(counts[key] ?? 0)));
          const valueLkr = qty * denom;
          const isOpen = Boolean(expandedDenoms[key]);
          const draft = quickDrafts[key] || { bundlesOrBags: 0, packetsOrRolls: 0, loose: 0 };
          const mult = activeCoinConfig[key] || { bagSize: 500, rollSize: 50 };
          const majorMult = isCoin ? mult.bagSize : 1000;
          const minorMult = isCoin ? mult.rollSize : 100;

          const expectedQty = expectedCounts ? Number(expectedCounts[key] ?? 0) : null;
          const varianceQty = expectedQty !== null ? qty - expectedQty : null;

          return (
            <div key={key} className="p-3 sm:px-4 sm:py-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                {/* Denomination label */}
                <div className="md:col-span-3 flex items-center justify-between md:justify-start gap-2">
                  <div>
                    <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      Rs. {denom.toLocaleString('en-US')}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isCoin ? 'Coin Denomination' : 'Currency Note'}
                    </div>
                  </div>

                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => toggleHelper(key, isCoin)}
                      className={`md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                        isOpen
                          ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>{isCoin ? 'Bag/Roll' : 'Bundle'}</span>
                      {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                {/* Direct Piece Input + Desktop Helper Toggle */}
                <div className="md:col-span-4 flex items-center gap-2">
                  <div className="flex-1">
                    <label className="sr-only" htmlFor={`denom-${bookType}-${key}`}>
                      Rs. {denom} piece count
                    </label>
                    <input
                      id={`denom-${bookType}-${key}`}
                      type="number"
                      min={0}
                      step={1}
                      disabled={disabled}
                      value={qty === 0 ? '' : qty}
                      placeholder="0"
                      onChange={(e) => handleDirectInput(key, e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums text-right rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => toggleHelper(key, isCoin)}
                      title={isCoin ? 'Open Bag & Roll quick calculator' : 'Open Bundle & Packet quick calculator'}
                      className={`hidden md:inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg text-xs font-medium border transition whitespace-nowrap shrink-0 cursor-pointer ${
                        isOpen
                          ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>{isCoin ? 'Bags/Rolls' : 'Bundles'}</span>
                    </button>
                  )}
                </div>

                {/* Cell Output: Pieces & Formatted LKR Value (+ Optional Expected/Variance) */}
                <div className="md:col-span-5 flex flex-wrap items-center justify-between md:justify-end gap-x-5 gap-y-1 text-right">
                  {expectedQty !== null && (
                    <div className="text-left md:text-right">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Exp: <span className="font-mono tabular-nums">{formatPieces(expectedQty)}</span>
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums font-semibold ${
                          varianceQty === 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : varianceQty && varianceQty > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        Var: {varianceQty && varianceQty > 0 ? `+${formatPieces(varianceQty)}` : formatPieces(varianceQty || 0)}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatPieces(qty)} {isCoin ? 'coins' : 'pcs'}
                    </div>
                    <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatLkr(valueLkr)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Expandable Quick-Count Calculator */}
              {isOpen && !disabled && (
                <div className="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {isCoin
                        ? `Quick Coin-Bag Calculator (Rs. ${denom})`
                        : `Quick Bundle & Packet Calculator (Rs. ${denom})`}
                    </span>
                    <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400 font-semibold">
                      [{draft.bundlesOrBags} × {majorMult.toLocaleString()}] + [{draft.packetsOrRolls} ×{' '}
                      {minorMult.toLocaleString()}] + [{draft.loose}] = {formatPieces(qty)}{' '}
                      {isCoin ? 'coins' : 'notes'} ({formatLkr(valueLkr)})
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          {isCoin ? `Bags (×${majorMult})` : 'Bundles (×1,000)'}
                        </label>
                        {isCoin && (
                          <input
                            type="number"
                            min={1}
                            aria-label={`Coins per bag for Rs ${denom}`}
                            value={mult.bagSize}
                            onChange={(e) =>
                              updateCoinMultiplier(key, 'bagSize', Number(e.target.value))
                            }
                            className="w-16 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-right rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            title="Editable coins per bag"
                          />
                        )}
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft.bundlesOrBags === 0 ? '' : draft.bundlesOrBags}
                        placeholder="0"
                        onChange={(e) =>
                          handleQuickInput(key, isCoin, 'bundlesOrBags', e.target.value)
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          {isCoin ? `Rolls (×${minorMult})` : 'Packets (×100)'}
                        </label>
                        {isCoin && (
                          <input
                            type="number"
                            min={1}
                            aria-label={`Coins per roll for Rs ${denom}`}
                            value={mult.rollSize}
                            onChange={(e) =>
                              updateCoinMultiplier(key, 'rollSize', Number(e.target.value))
                            }
                            className="w-16 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-right rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            title="Editable coins per roll"
                          />
                        )}
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft.packetsOrRolls === 0 ? '' : draft.packetsOrRolls}
                        placeholder="0"
                        onChange={(e) =>
                          handleQuickInput(key, isCoin, 'packetsOrRolls', e.target.value)
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {isCoin ? 'Loose Coins' : 'Loose Pieces'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft.loose === 0 ? '' : draft.loose}
                        placeholder="0"
                        onChange={(e) => handleQuickInput(key, isCoin, 'loose', e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
