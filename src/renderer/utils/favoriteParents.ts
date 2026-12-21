import { useCallback, useEffect, useState } from 'react';
import {
  getSharedStorageItem,
  setSharedStorageItem,
} from 'renderer/components/autoResearch/shared';
import type { Dashboard } from 'renderer/components/autoResearch/types';
import { sameTrainedUmaInstance } from './trainedUmaIdentity';

export const FAVORITE_PARENTS_STORAGE_KEY = 'autoResearch.favoriteParents.v1';
const FAVORITES_CHANGED_EVENT = 'umashow:favorite-parents-changed';

export type FavoriteParentEntry = {
  key: string;
  selectionId: string;
  viewerId: number;
  roleId?: string;
  cardId: number;
  charaId: number;
  name: string;
  ownerName: string;
  source: 'own' | 'rental';
  origin?: 'local' | 'scanned' | 'bili';
  savedAt: string;
  /** Optional full Dashboard parent snapshot for offline/Bilibili display. */
  snapshot?: Dashboard['parents'][number];
};

type FavoriteStoreState = {
  version: 1;
  entries: Record<string, FavoriteParentEntry>;
};

function readStore(): FavoriteStoreState {
  try {
    const raw = getSharedStorageItem(FAVORITE_PARENTS_STORAGE_KEY);
    if (!raw) return { version: 1, entries: {} };
    const parsed = JSON.parse(raw) as Partial<FavoriteStoreState>;
    if (!parsed || typeof parsed.entries !== 'object' || !parsed.entries) {
      return { version: 1, entries: {} };
    }
    return { version: 1, entries: parsed.entries };
  } catch {
    return { version: 1, entries: {} };
  }
}

function writeStore(next: FavoriteStoreState) {
  setSharedStorageItem(FAVORITE_PARENTS_STORAGE_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(FAVORITES_CHANGED_EVENT));
  }
}

export type FavoriteCandidateLike = {
  selection_id?: string;
  selectionId?: string;
  instance_id?: number;
  trainedCharaId?: number;
  viewer_id?: number;
  viewerId?: number;
  roleId?: string;
  card_id?: number;
  cardId?: number;
  chara_id?: number;
  umaId?: number;
  name?: string;
  owner_name?: string;
  ownerName?: string;
  source?: 'own' | 'rental';
  origin?: 'local' | 'scanned' | 'bili';
};

export function favoriteKeyForHorse(horse: FavoriteCandidateLike): string {
  const selectionId = String(
    horse.selection_id || horse.selectionId || '',
  ).trim();
  if (selectionId) return selectionId;
  const viewerId = Number(horse.viewer_id ?? horse.viewerId ?? 0) || 0;
  const cardId = Number(horse.card_id ?? horse.cardId ?? 0) || 0;
  const source = horse.source === 'own' ? 'own' : 'rental';
  const instanceId = horse.instance_id || horse.trainedCharaId || cardId;
  return `${source}:${viewerId}:${instanceId}`;
}

function matchingFavoriteKeys(
  entries: Record<string, FavoriteParentEntry>,
  horse: FavoriteCandidateLike,
): string[] {
  const key = favoriteKeyForHorse(horse);
  if (key.startsWith('own:')) {
    return Object.keys(entries).filter((saved) =>
      sameTrainedUmaInstance(saved, key),
    );
  }
  if (entries[key]) return [key];
  // A Bilibili listing identifies a player's representative by card only.
  // Link it to a rental favorite only when the saved instance is unambiguous.
  if (!key.startsWith('bili:')) return [];
  const viewerId = Number(horse.viewer_id ?? horse.viewerId);
  const cardId = Number(horse.card_id ?? horse.cardId);
  const rentals = Object.keys(entries).filter(
    (saved) =>
      saved.startsWith('rental:') &&
      entries[saved].viewerId === viewerId &&
      entries[saved].cardId === cardId,
  );
  return rentals.length === 1 ? rentals : [];
}

export function isHorseFavorited(
  entries: Record<string, FavoriteParentEntry>,
  horse: FavoriteCandidateLike,
): boolean {
  return (
    Boolean(entries[favoriteKeyForHorse(horse)]) ||
    matchingFavoriteKeys(entries, horse).length > 0
  );
}

export function toggleFavoriteHorse(
  horse: FavoriteCandidateLike,
  snapshot?: Dashboard['parents'][number],
): boolean {
  const store = readStore();
  const key = favoriteKeyForHorse(horse);
  const viewerId = Number(horse.viewer_id ?? horse.viewerId ?? 0) || 0;
  const cardId = Number(horse.card_id ?? horse.cardId ?? 0) || 0;
  const matchedKeys = matchingFavoriteKeys(store.entries, horse);

  if (matchedKeys.length > 0) {
    const nextEntries = { ...store.entries };
    matchedKeys.forEach((matched) => {
      delete nextEntries[matched];
    });
    writeStore({ version: 1, entries: nextEntries });
    return false;
  }

  const charaId =
    Number(horse.chara_id ?? horse.umaId ?? 0) ||
    (cardId > 0 ? Math.floor(cardId / 100) : 0);
  const entry: FavoriteParentEntry = {
    key,
    selectionId: key,
    viewerId,
    roleId: horse.roleId || (viewerId > 0 ? String(viewerId) : undefined),
    cardId,
    charaId,
    name: String(horse.name || `马娘 ${charaId || cardId}`),
    ownerName: String(horse.owner_name ?? horse.ownerName ?? ''),
    source: horse.source === 'own' ? 'own' : 'rental',
    origin: horse.origin,
    savedAt: new Date().toISOString(),
    snapshot,
  };
  writeStore({
    version: 1,
    entries: { ...store.entries, [key]: entry },
  });
  return true;
}

export function listFavoriteHorses(): FavoriteParentEntry[] {
  return Object.values(readStore().entries).sort((left, right) =>
    right.savedAt.localeCompare(left.savedAt),
  );
}

export function useFavoriteParents() {
  const [entries, setEntries] = useState<Record<string, FavoriteParentEntry>>(
    () => readStore().entries,
  );

  useEffect(() => {
    const sync = () => setEntries(readStore().entries);
    window.addEventListener(FAVORITES_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(FAVORITES_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const isFavorite = useCallback(
    (horse: FavoriteCandidateLike) => isHorseFavorited(entries, horse),
    [entries],
  );

  const toggleFavorite = useCallback(
    (horse: FavoriteCandidateLike, snapshot?: Dashboard['parents'][number]) =>
      toggleFavoriteHorse(horse, snapshot),
    [],
  );

  const favoritesList = Object.values(entries).sort((left, right) =>
    right.savedAt.localeCompare(left.savedAt),
  );

  return {
    entries,
    favoritesList,
    favoriteCount: favoritesList.length,
    isFavorite,
    toggleFavorite,
  };
}
