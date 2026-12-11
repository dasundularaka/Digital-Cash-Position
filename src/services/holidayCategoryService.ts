import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  query,
  orderBy,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { HolidayCategory, HolidayCategoryColorKey } from '../types';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';

const HOLIDAY_CATEGORIES_COLLECTION = 'holidayCategories';
const LOCAL_CACHE_KEY = 'ot_claim_holiday_categories_v1';

export interface HolidayColorTheme {
  key: HolidayCategoryColorKey;
  label: string;
  textClass: string;
  swatchClass: string;
  softBgClass: string;
  softTextClass: string;
  borderClass: string;
  ringClass: string;
  hex: string;
}

export const HOLIDAY_COLOR_PALETTE: HolidayColorTheme[] = [
  {
    key: 'purple',
    label: 'Purple',
    textClass: 'text-purple-700 dark:text-purple-300 hc-dark:text-purple-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-purple-600 dark:bg-purple-400',
    softBgClass: 'bg-purple-50 dark:bg-purple-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-purple-800 dark:text-purple-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-purple-200 dark:border-purple-700/70 hc-dark:border-purple-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-purple-500 dark:ring-purple-400',
    hex: '#9333ea',
  },
  {
    key: 'amber',
    label: 'Amber Gold',
    textClass: 'text-amber-700 dark:text-amber-300 hc-dark:text-amber-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-amber-600 dark:bg-amber-400',
    softBgClass: 'bg-amber-50 dark:bg-amber-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-amber-800 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-amber-200 dark:border-amber-700/70 hc-dark:border-amber-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-amber-500 dark:ring-amber-400',
    hex: '#d97706',
  },
  {
    key: 'sky',
    label: 'Sky Blue',
    textClass: 'text-sky-700 dark:text-sky-300 hc-dark:text-sky-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-sky-600 dark:bg-sky-400',
    softBgClass: 'bg-sky-50 dark:bg-sky-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-sky-800 dark:text-sky-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-sky-200 dark:border-sky-700/70 hc-dark:border-sky-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-sky-500 dark:ring-sky-400',
    hex: '#0284c7',
  },
  {
    key: 'rose',
    label: 'Crimson Rose',
    textClass: 'text-rose-700 dark:text-rose-300 hc-dark:text-rose-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-rose-600 dark:bg-rose-400',
    softBgClass: 'bg-rose-50 dark:bg-rose-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-rose-800 dark:text-rose-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-rose-200 dark:border-rose-700/70 hc-dark:border-rose-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-rose-500 dark:ring-rose-400',
    hex: '#e11d48',
  },
  {
    key: 'emerald',
    label: 'Emerald Green',
    textClass: 'text-emerald-700 dark:text-emerald-300 hc-dark:text-emerald-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-emerald-600 dark:bg-emerald-400',
    softBgClass: 'bg-emerald-50 dark:bg-emerald-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-emerald-800 dark:text-emerald-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-emerald-200 dark:border-emerald-700/70 hc-dark:border-emerald-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-emerald-500 dark:ring-emerald-400',
    hex: '#059669',
  },
  {
    key: 'indigo',
    label: 'Indigo',
    textClass: 'text-indigo-700 dark:text-indigo-300 hc-dark:text-sky-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-indigo-600 dark:bg-indigo-400',
    softBgClass: 'bg-indigo-50 dark:bg-indigo-950/70 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-indigo-800 dark:text-indigo-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-indigo-200 dark:border-indigo-700/70 hc-dark:border-sky-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-indigo-500 dark:ring-indigo-400',
    hex: '#4f46e5',
  },
  {
    key: 'orange',
    label: 'Tangerine',
    textClass: 'text-orange-700 dark:text-orange-300 hc-dark:text-orange-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-orange-600 dark:bg-orange-400',
    softBgClass: 'bg-orange-50 dark:bg-orange-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-orange-800 dark:text-orange-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-orange-200 dark:border-orange-700/70 hc-dark:border-orange-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-orange-500 dark:ring-orange-400',
    hex: '#ea580c',
  },
  {
    key: 'teal',
    label: 'Teal',
    textClass: 'text-teal-700 dark:text-teal-300 hc-dark:text-teal-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-teal-600 dark:bg-teal-400',
    softBgClass: 'bg-teal-50 dark:bg-teal-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-teal-800 dark:text-teal-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-teal-200 dark:border-teal-700/70 hc-dark:border-teal-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-teal-500 dark:ring-teal-400',
    hex: '#0d9488',
  },
  {
    key: 'pink',
    label: 'Magenta Pink',
    textClass: 'text-pink-700 dark:text-pink-300 hc-dark:text-pink-200 hc-amber:text-amber-300 hc-light:text-black',
    swatchClass: 'bg-pink-600 dark:bg-pink-400',
    softBgClass: 'bg-pink-50 dark:bg-pink-950/65 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-pink-800 dark:text-pink-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-pink-200 dark:border-pink-700/70 hc-dark:border-pink-400 hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-pink-500 dark:ring-pink-400',
    hex: '#db2777',
  },
  {
    key: 'slate',
    label: 'Slate Charcoal',
    textClass: 'text-slate-700 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    swatchClass: 'bg-slate-700 dark:bg-slate-400',
    softBgClass: 'bg-slate-100 dark:bg-slate-800/80 hc-dark:bg-black hc-amber:bg-black',
    softTextClass: 'text-slate-800 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black',
    borderClass: 'border-slate-300 dark:border-slate-600/80 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black',
    ringClass: 'ring-slate-600 dark:ring-slate-400',
    hex: '#334155',
  },
];

export const DEFAULT_HOLIDAY_CATEGORIES: HolidayCategory[] = [
  {
    id: 'poya',
    name: 'Poya',
    shortName: 'Poya',
    color: 'purple',
    isDefault: true,
    order: 1,
  },
  {
    id: 'bank',
    name: 'Bank',
    shortName: 'Bank',
    color: 'amber',
    isDefault: true,
    order: 2,
  },
  {
    id: 'mercantile',
    name: 'Mercantile',
    shortName: 'Mercantile',
    color: 'sky',
    isDefault: true,
    order: 3,
  },
  {
    id: 'other',
    name: 'Other Holidays',
    shortName: 'Other Holidays',
    color: 'rose',
    isDefault: true,
    order: 4,
  },
];

export function getHolidayColorTheme(colorKey?: string): HolidayColorTheme {
  const found = HOLIDAY_COLOR_PALETTE.find(
    (c) => c.key === colorKey || c.hex.toLowerCase() === (colorKey || '').toLowerCase()
  );
  return found || HOLIDAY_COLOR_PALETTE[0];
}

function readCachedCategories(): HolidayCategory[] {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return DEFAULT_HOLIDAY_CATEGORIES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return sortCategories(parsed);
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_HOLIDAY_CATEGORIES;
}

function writeCachedCategories(categories: HolidayCategory[]): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(categories));
  } catch {
    // ignore storage errors
  }
}

export function sortCategories(list: HolidayCategory[]): HolidayCategory[] {
  return [...list].sort((a, b) => {
    const oa = typeof a.order === 'number' ? a.order : 999;
    const ob = typeof b.order === 'number' ? b.order : 999;
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Merges Firestore custom/configured categories with the 4 baseline default categories
 * so default categories remain available even before first Firestore write.
 */
function mergeWithDefaults(firestoreList: HolidayCategory[]): HolidayCategory[] {
  if (firestoreList.length === 0) return DEFAULT_HOLIDAY_CATEGORIES;

  const map = new Map<string, HolidayCategory>();
  for (const def of DEFAULT_HOLIDAY_CATEGORIES) {
    map.set(def.id, def);
  }
  for (const item of firestoreList) {
    if (!item?.id) continue;
    const existing = map.get(item.id);
    map.set(item.id, existing ? { ...existing, ...item } : item);
  }
  return sortCategories(Array.from(map.values()));
}

/**
 * Resolves any Holiday record (legacy or newly created) to its matching HolidayCategory.
 */
export function resolveHolidayCategory(
  holiday: { type?: string; name?: string; description?: string },
  categories: HolidayCategory[] = DEFAULT_HOLIDAY_CATEGORIES
): HolidayCategory {
  const safeList = categories.length > 0 ? categories : DEFAULT_HOLIDAY_CATEGORIES;
  const rawType = (holiday.type || '').trim().toLowerCase();
  const nameLower = (holiday.name || '').toLowerCase();

  // 1. Exact category ID match (e.g. 'poya', 'bank', 'mercantile', 'other', or custom slug)
  const exact = safeList.find((c) => c.id.toLowerCase() === rawType);
  if (exact) return exact;

  // 2. Smart legacy mapping: 'public' -> 'poya' if name includes "poya", else 'other'
  if (rawType === 'public') {
    if (nameLower.includes('poya')) {
      const poyaCat = safeList.find((c) => c.id === 'poya');
      if (poyaCat) return poyaCat;
    }
    const otherCat = safeList.find((c) => c.id === 'other');
    if (otherCat) return otherCat;
  }

  // 3. 'special' maps to 'other' unless there's a custom category named 'special'
  if (rawType === 'special') {
    const otherCat = safeList.find((c) => c.id === 'other');
    if (otherCat) return otherCat;
  }

  // 4. Fallback to 'other' or first available category
  return safeList.find((c) => c.id === 'other') || safeList[0];
}

/**
 * Real-time subscription to Holiday Categories.
 */
export function subscribeToHolidayCategories(
  onUpdate: (categories: HolidayCategory[]) => void
): () => void {
  // Emit cached/default immediately to prevent flicker
  onUpdate(readCachedCategories());

  try {
    const q = query(collection(db, HOLIDAY_CATEGORIES_COLLECTION), orderBy('order', 'asc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const remote: HolidayCategory[] = [];
        snapshot.forEach((docSnap) => {
          remote.push({ ...(docSnap.data() as HolidayCategory), id: docSnap.id });
        });
        const merged = mergeWithDefaults(remote);
        writeCachedCategories(merged);
        onUpdate(merged);
      },
      (error) => {
        console.warn('Could not subscribe to holidayCategories collection, using cached defaults', error);
        onUpdate(readCachedCategories());
      }
    );
  } catch (err) {
    console.warn('Holiday category subscription fallback', err);
    onUpdate(readCachedCategories());
    return () => {};
  }
}

export async function getHolidayCategories(): Promise<HolidayCategory[]> {
  try {
    const q = query(collection(db, HOLIDAY_CATEGORIES_COLLECTION), orderBy('order', 'asc'));
    const snap = await getDocs(q);
    const remote: HolidayCategory[] = [];
    snap.forEach((docSnap) => {
      remote.push({ ...(docSnap.data() as HolidayCategory), id: docSnap.id });
    });
    const merged = mergeWithDefaults(remote);
    writeCachedCategories(merged);
    return merged;
  } catch {
    return readCachedCategories();
  }
}

export function slugifyCategoryId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `custom_${Date.now()}`;
}

export async function saveHolidayCategory(
  category: Omit<HolidayCategory, 'id'> & { id?: string }
): Promise<HolidayCategory> {
  const cleanName = category.name.trim();
  const id = category.id || slugifyCategoryId(cleanName);
  const nowIso = new Date().toISOString();

  const fullCategory: HolidayCategory = {
    id,
    name: cleanName,
    shortName: category.shortName?.trim() || cleanName,
    color: category.color || 'indigo',
    isDefault: !!category.isDefault,
    order: typeof category.order === 'number' ? category.order : 10,
    createdAt: category.createdAt || nowIso,
    updatedAt: nowIso,
  };

  // Update local cache immediately for crisp UX
  const current = readCachedCategories();
  const idx = current.findIndex((c) => c.id === id);
  const next = idx >= 0
    ? current.map((c) => (c.id === id ? fullCategory : c))
    : [...current, fullCategory];
  writeCachedCategories(sortCategories(next));

  await setDoc(
    doc(db, HOLIDAY_CATEGORIES_COLLECTION, id),
    sanitizeFirestoreData(fullCategory)
  );
  return fullCategory;
}

export async function deleteHolidayCategory(id: string): Promise<void> {
  const current = readCachedCategories().filter((c) => c.id !== id);
  writeCachedCategories(current);
  await deleteDoc(doc(db, HOLIDAY_CATEGORIES_COLLECTION, id));
}
