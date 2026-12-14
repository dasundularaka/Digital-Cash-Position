import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import {
  DynamicIslandItem,
  dismissIslandNotification,
  subscribeIslandNotifications,
} from '../../utils/dynamicIslandBus';

export const ToastBar: React.FC = () => {
  const [items, setItems] = useState<DynamicIslandItem[]>([]);

  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    const unsub = subscribeIslandNotifications((event) => {
      if (event.type === 'clear') {
        timers.forEach((t) => clearTimeout(t));
        timers.clear();
        setItems([]);
        return;
      }

      if (event.type === 'dismiss') {
        const t = timers.get(event.id);
        if (t) clearTimeout(t);
        timers.delete(event.id);
        setItems((prev) => prev.filter((i) => i.id !== event.id));
        return;
      }

      if (event.type === 'push') {
        const next = event.item;
        setItems((prev) => [...prev.filter((i) => i.id !== next.id), next].slice(-3));
        if (!next.sticky) {
          const existingTimer = timers.get(next.id);
          if (existingTimer) clearTimeout(existingTimer);
          const t = setTimeout(() => {
            timers.delete(next.id);
            setItems((prev) => prev.filter((i) => i.id !== next.id));
          }, next.durationMs || 4800);
          timers.set(next.id, t);
        }
      }
    });

    return () => {
      unsub();
      timers.forEach((t) => clearTimeout(t));
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print fixed bottom-3 right-3 left-3 sm:top-16 sm:bottom-auto sm:left-auto sm:w-96 z-40 flex flex-col gap-2 pointer-events-none"
    >
      {items.map((item) => {
        const toneClasses =
          item.tone === 'error'
            ? 'bg-rose-50 dark:bg-rose-950/95 border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-100'
            : item.tone === 'warning'
            ? 'bg-amber-50 dark:bg-amber-950/95 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
            : item.tone === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/95 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100';

        const Icon =
          item.tone === 'error'
            ? AlertCircle
            : item.tone === 'warning'
            ? AlertTriangle
            : item.tone === 'success'
            ? CheckCircle2
            : Info;

        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg border shadow-md transition-all animate-slide-down ${toneClasses}`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold leading-snug">{item.title}</p>
              {item.subtitle && (
                <p className="text-xs opacity-85 mt-0.5 leading-snug break-words">{item.subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissIslandNotification(item.id)}
              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
