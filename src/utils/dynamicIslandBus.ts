export type DynamicIslandTone = 'info' | 'success' | 'warning' | 'error' | 'system';

export interface DynamicIslandInput {
  id?: string;
  title: string;
  subtitle?: string;
  tone?: DynamicIslandTone;
  label?: string;
  durationMs?: number;
  sticky?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  onClick?: () => void;
  /** Optional saved Notification Center document ID to open details on click */
  notificationId?: string;
}

export interface DynamicIslandItem {
  id: string;
  title: string;
  subtitle?: string;
  tone: DynamicIslandTone;
  label?: string;
  durationMs: number;
  sticky?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  onClick?: () => void;
  notificationId?: string;
  createdAt: number;
}

type IslandEvent =
  | { type: 'push'; item: DynamicIslandItem }
  | { type: 'dismiss'; id: string }
  | { type: 'clear' };

type IslandListener = (event: IslandEvent) => void;

const listeners = new Set<IslandListener>();
const recentDedupeMap = new Map<string, number>();
const pendingBuffer: DynamicIslandItem[] = [];
const DEDUPE_WINDOW_MS = 1200;
const PENDING_BUFFER_TTL_MS = 4000;
const MAX_PENDING_BUFFER = 5;

const DEFAULT_DURATION_BY_TONE: Record<DynamicIslandTone, number> = {
  info: 4600,
  success: 4200,
  warning: 5800,
  error: 6800,
  system: 5600,
};

const prunePendingBuffer = (now: number) => {
  for (let i = pendingBuffer.length - 1; i >= 0; i -= 1) {
    if (now - pendingBuffer[i].createdAt > PENDING_BUFFER_TTL_MS) {
      pendingBuffer.splice(i, 1);
    }
  }
};

const emit = (event: IslandEvent) => {
  if (listeners.size === 0) {
    const now = Date.now();
    prunePendingBuffer(now);
    if (event.type === 'push') {
      const existingIdx = pendingBuffer.findIndex((i) => i.id === event.item.id);
      if (existingIdx >= 0) pendingBuffer.splice(existingIdx, 1);
      pendingBuffer.push(event.item);
      if (pendingBuffer.length > MAX_PENDING_BUFFER) {
        pendingBuffer.splice(0, pendingBuffer.length - MAX_PENDING_BUFFER);
      }
    } else if (event.type === 'dismiss') {
      const idx = pendingBuffer.findIndex((i) => i.id === event.id);
      if (idx >= 0) pendingBuffer.splice(idx, 1);
    } else if (event.type === 'clear') {
      pendingBuffer.length = 0;
    }
    return;
  }

  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // Ignore subscriber errors so one broken consumer cannot block notifications
    }
  });
};

const cleanText = (value?: string): string => {
  if (!value) return '';
  return String(value).replace(/\s+/g, ' ').trim();
};

const cleanupDedupe = (now: number) => {
  if (recentDedupeMap.size < 40) return;
  for (const [key, ts] of recentDedupeMap.entries()) {
    if (now - ts > DEDUPE_WINDOW_MS * 3) {
      recentDedupeMap.delete(key);
    }
  }
};

export const showIslandNotification = (input: DynamicIslandInput): string | null => {
  const title = cleanText(input.title);
  const subtitle = cleanText(input.subtitle);
  if (!title && !subtitle) return null;

  const tone: DynamicIslandTone = input.tone || 'info';
  const now = Date.now();
  const dedupeKey = `${tone}::${title.toLowerCase()}::${subtitle.toLowerCase()}`;
  const lastSeen = recentDedupeMap.get(dedupeKey);
  if (lastSeen && now - lastSeen < DEDUPE_WINDOW_MS) {
    return null;
  }
  recentDedupeMap.set(dedupeKey, now);
  cleanupDedupe(now);

  const id =
    input.id ||
    `di_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const item: DynamicIslandItem = {
    id,
    title: title || subtitle,
    subtitle: title && subtitle ? subtitle : undefined,
    tone,
    label: cleanText(input.label) || undefined,
    durationMs:
      typeof input.durationMs === 'number' && input.durationMs > 0
        ? input.durationMs
        : DEFAULT_DURATION_BY_TONE[tone],
    sticky: Boolean(input.sticky),
    actionLabel: cleanText(input.actionLabel) || undefined,
    onAction: input.onAction,
    onClick: input.onClick,
    notificationId: cleanText(input.notificationId) || undefined,
    createdAt: now,
  };

  emit({ type: 'push', item });
  return id;
};

export const showIslandError = (message: string, title?: string, durationMs = 6800): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'error',
    label: 'Error',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle && cleanedTitle.toLowerCase() !== cleanedMsg.toLowerCase() ? cleanedMsg : undefined,
    durationMs,
  });
};

export const showIslandSuccess = (message: string, title?: string, durationMs = 4200): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'success',
    label: 'Done',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle && cleanedTitle.toLowerCase() !== cleanedMsg.toLowerCase() ? cleanedMsg : undefined,
    durationMs,
  });
};

export const showIslandWarning = (message: string, title?: string, durationMs = 5800): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'warning',
    label: 'Notice',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle && cleanedTitle.toLowerCase() !== cleanedMsg.toLowerCase() ? cleanedMsg : undefined,
    durationMs,
  });
};

export const showIslandInfo = (message: string, title?: string, durationMs = 4600): string | null => {
  const cleanedMsg = cleanText(message);
  if (!cleanedMsg) return null;
  const cleanedTitle = cleanText(title);
  return showIslandNotification({
    tone: 'info',
    label: 'Info',
    title: cleanedTitle || cleanedMsg,
    subtitle: cleanedTitle && cleanedTitle.toLowerCase() !== cleanedMsg.toLowerCase() ? cleanedMsg : undefined,
    durationMs,
  });
};

export const dismissIslandNotification = (id: string) => {
  if (!id) return;
  emit({ type: 'dismiss', id });
};

export const clearIslandNotifications = () => {
  emit({ type: 'clear' });
};

export const subscribeIslandNotifications = (listener: IslandListener): (() => void) => {
  listeners.add(listener);

  // Flush any notifications emitted just before the Dynamic Island host finished mounting
  if (pendingBuffer.length > 0) {
    const now = Date.now();
    prunePendingBuffer(now);
    const itemsToFlush = pendingBuffer.splice(0, pendingBuffer.length);
    itemsToFlush.forEach((item) => {
      try {
        listener({ type: 'push', item });
      } catch {
        // ignore subscriber error
      }
    });
  }

  return () => {
    listeners.delete(listener);
  };
};
