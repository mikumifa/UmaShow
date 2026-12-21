import type {
  BilibiliUmaAuthInfo,
  BilibiliUmaFactor,
  BilibiliUmaFactorFilter,
  BilibiliUmaRecord,
  BilibiliUmaSearchParams,
  BilibiliUmaSearchResult,
  BilibiliQrGenerateResult,
  BilibiliQrPollResult,
} from 'main/handle/BilibiliUmaProtocol';
import type { Dashboard, FactorInfo } from 'renderer/components/autoResearch/types';
import { UMDB } from 'renderer/utils/umdb';

export type {
  BilibiliUmaAuthInfo,
  BilibiliUmaFactor,
  BilibiliUmaFactorFilter,
  BilibiliUmaRecord,
  BilibiliUmaSearchParams,
  BilibiliUmaSearchResult,
  BilibiliQrGenerateResult,
  BilibiliQrPollResult,
};

export type AptitudeFactorKey =
  | 'turf'
  | 'dirt'
  | 'short'
  | 'mile'
  | 'middle'
  | 'long'
  | 'nige'
  | 'senko'
  | 'sashi'
  | 'oikomi';

export const APTITUDE_KEY_TO_GROUP_ID: Record<AptitudeFactorKey, number> = {
  turf: 11,
  dirt: 12,
  nige: 21,
  senko: 22,
  sashi: 23,
  oikomi: 24,
  short: 31,
  mile: 32,
  middle: 33,
  long: 34,
};

export const GROUP_ID_TO_APTITUDE_KEY: Record<number, AptitudeFactorKey> = {
  11: 'turf',
  12: 'dirt',
  21: 'nige',
  22: 'senko',
  23: 'sashi',
  24: 'oikomi',
  31: 'short',
  32: 'mile',
  33: 'middle',
  34: 'long',
};

export type BlueFactorKey = 'speed' | 'stamina' | 'power' | 'guts' | 'wisdom';

export const BLUE_KEY_TO_GROUP_ID: Record<BlueFactorKey, number> = {
  speed: 1,
  stamina: 2,
  power: 3,
  guts: 4,
  wisdom: 5,
};

export const BLUE_GROUP_ID_TO_KEY: Record<
  number,
  { key: BlueFactorKey; name: string }
> = {
  1: { key: 'speed', name: '速度' },
  2: { key: 'stamina', name: '耐力' },
  3: { key: 'power', name: '力量' },
  4: { key: 'guts', name: '毅力' },
  5: { key: 'wisdom', name: '智力' },
};

function clampStars(value: number): 1 | 2 | 3 {
  if (value >= 3) return 3;
  if (value === 2) return 2;
  return 1;
}

function factorCategoryFromBiliType(
  type: BilibiliUmaFactor['type'],
): FactorInfo['category'] {
  if (type === 1) return 'stat';
  if (type === 2) return 'aptitude';
  if (type === 3) return 'unique';
  return 'white';
}

function factorTypeFromBiliType(type: BilibiliUmaFactor['type']): number {
  if (type === 1) return 1;
  if (type === 2) return 2;
  if (type === 3) return 3;
  if (type === 6) return 6;
  if (type === 5) return 5;
  return 4;
}

/**
 * Split parent star totals (total_rarity - rarity) across two synthetic parent
 * slots (each capped at 3★ per factor) so local lineage components and filters
 * see exact total stars while preserving self stars faithfully.
 */
function splitParentStars(totalParentStars: number): [number, number] {
  const clamped = Math.max(0, Math.min(6, Math.trunc(totalParentStars)));
  const first = Math.min(3, clamped);
  const second = Math.min(3, Math.max(0, clamped - first));
  return [first, second];
}

const BILI_ICON_MAP_STORAGE_KEY = 'bilibiliUma.heroCardIconMap.v1';

let iconMapLoadedFromStorage = false;
const bilibiliIconKeyToCardId = new Map<string, number>();
let iconMetaFetchPromise: Promise<void> | null = null;

export function normalizeBilibiliImageUrl(url?: string): string | undefined {
  const trimmed = String(url || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice(7)}`;
  return trimmed;
}

function bilibiliIconLookupKeys(url?: string): string[] {
  const normalized = normalizeBilibiliImageUrl(url);
  if (!normalized) return [];
  const keys: string[] = [];
  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.toLowerCase();
    const withoutResize = pathname.split('@')[0];
    if (withoutResize) keys.push(withoutResize);
    const file = withoutResize.split('/').pop() || '';
    if (file) keys.push(file);
    const stem = file.replace(/\.[a-z0-9]+$/i, '');
    if (stem && stem.length >= 12) keys.push(stem);
  } catch {
    const clean = normalized.split('?')[0].split('@')[0].toLowerCase();
    if (clean) keys.push(clean);
  }
  return keys;
}

function loadStoredIconMapOnce() {
  if (iconMapLoadedFromStorage) return;
  iconMapLoadedFromStorage = true;
  try {
    const raw = localStorage.getItem(BILI_ICON_MAP_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, number>;
    if (!parsed || typeof parsed !== 'object') return;
    Object.entries(parsed).forEach(([key, cardId]) => {
      const id = Number(cardId || 0);
      if (key && id > 0) bilibiliIconKeyToCardId.set(key, id);
    });
  } catch {
    // ignore storage errors
  }
}

function persistIconMap() {
  try {
    const record: Record<string, number> = {};
    bilibiliIconKeyToCardId.forEach((cardId, key) => {
      if (!key.includes('/')) {
        record[key] = cardId;
      }
    });
    localStorage.setItem(BILI_ICON_MAP_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage quota errors
  }
}

export function registerBilibiliHeroCardIcons(
  cards: Array<{ card_id?: number; icon_url?: string }>,
): boolean {
  loadStoredIconMapOnce();
  let changed = false;
  cards.forEach((card) => {
    const cardId = Number(card?.card_id || 0);
    if (!cardId || !card?.icon_url) return;
    bilibiliIconLookupKeys(card.icon_url).forEach((key) => {
      if (bilibiliIconKeyToCardId.get(key) !== cardId) {
        bilibiliIconKeyToCardId.set(key, cardId);
        changed = true;
      }
    });
  });
  if (changed) persistIconMap();
  return changed;
}

export function resolveBilibiliCardIdFromIconUrl(url?: string): number {
  loadStoredIconMapOnce();
  const keys = bilibiliIconLookupKeys(url);
  for (const key of keys) {
    const matched = bilibiliIconKeyToCardId.get(key);
    if (matched) return matched;
  }
  const normalized = normalizeBilibiliImageUrl(url) || '';
  const match = normalized.match(/(?:^|[^0-9])(10\d{4})(?:[^0-9]|$)/);
  if (match) {
    const parsed = Number(match[1]);
    if (UMDB.cards?.[parsed]) return parsed;
  }
  return 0;
}

export async function ensureBilibiliHeroCardIcons(
  bridge?: ReturnType<typeof getBilibiliUmaBridge>,
): Promise<boolean> {
  loadStoredIconMapOnce();
  if (bilibiliIconKeyToCardId.size >= 40) return false;
  const targetBridge = bridge ?? getBilibiliUmaBridge();
  if (!targetBridge?.meta) return false;
  if (!iconMetaFetchPromise) {
    iconMetaFetchPromise = targetBridge
      .meta()
      .then((meta) => {
        if (Array.isArray(meta?.heroCards) && meta.heroCards.length > 0) {
          registerBilibiliHeroCardIcons(meta.heroCards);
        }
        return undefined;
      })
      .catch(() => undefined)
      .finally(() => {
        iconMetaFetchPromise = null;
      });
  }
  const before = bilibiliIconKeyToCardId.size;
  await iconMetaFetchPromise;
  return bilibiliIconKeyToCardId.size > before;
}

export type AdaptedBilibiliParent = Dashboard['parents'][number] & {
  biliOrigin: true;
  roleId: string;
  winRaceCount: number;
  iconUrl?: string;
  parentIconUrls?: [string?, string?];
  supportCard?: BilibiliUmaRecord['support_card'];
  biliFactors: BilibiliUmaFactor[];
};

export function adaptBilibiliRecordToDashboardParent(
  record: BilibiliUmaRecord,
): AdaptedBilibiliParent {
  const roleId = String(record.role_id || '').trim();
  const viewerId = Number(roleId) || 0;
  const cardId = Number(record.hero_card?.card_id || 0);
  const charaId = cardId ? Math.floor(cardId / 100) : 0;
  if (cardId && record.hero_card?.icon_url) {
    registerBilibiliHeroCardIcons([
      { card_id: cardId, icon_url: record.hero_card.icon_url },
    ]);
  }
  const rawHero = record.hero_card as BilibiliUmaRecord['hero_card'] & {
    card_id_f?: number;
    card_id_m?: number;
  };
  const parent1CardId =
    Number(rawHero?.card_id_f || 0) ||
    resolveBilibiliCardIdFromIconUrl(record.hero_card?.icon_url_f);
  const parent2CardId =
    Number(rawHero?.card_id_m || 0) ||
    resolveBilibiliCardIdFromIconUrl(record.hero_card?.icon_url_m);
  const parent1CharaId = parent1CardId ? Math.floor(parent1CardId / 100) : 0;
  const parent2CharaId = parent2CardId ? Math.floor(parent2CardId / 100) : 0;

  const factorsList = Array.isArray(record.hero_card?.factors)
    ? record.hero_card.factors
    : [];

  const selfFactors: FactorInfo[] = [];
  const parent1Factors: FactorInfo[] = [];
  const parent2Factors: FactorInfo[] = [];

  factorsList.forEach((factor) => {
    const category = factorCategoryFromBiliType(factor.type);
    const factorType = factorTypeFromBiliType(factor.type);
    const groupId = Number(factor.num || Math.floor(factor.factor_id / 100));
    const selfStars = Math.max(0, Math.min(3, Number(factor.rarity || 0)));
    const totalStars = Math.max(selfStars, Number(factor.total_rarity || 0));

    if (selfStars > 0) {
      selfFactors.push({
        id: Number(factor.factor_id || groupId * 100 + selfStars),
        name: String(factor.name || ''),
        stars: clampStars(selfStars),
        category,
        factor_type: factorType,
        factor_group_id: groupId,
      });
    }
    const [p1Stars, p2Stars] = splitParentStars(totalStars - selfStars);
    if (p1Stars > 0) {
      parent1Factors.push({
        id: Number(factor.factor_id || groupId * 100 + p1Stars),
        name: String(factor.name || ''),
        stars: clampStars(p1Stars),
        category,
        factor_type: factorType,
        factor_group_id: groupId,
      });
    }
    if (p2Stars > 0) {
      parent2Factors.push({
        id: Number(factor.factor_id || groupId * 100 + p2Stars),
        name: String(factor.name || ''),
        stars: clampStars(p2Stars),
        category,
        factor_type: factorType,
        factor_group_id: groupId,
      });
    }
  });

  const buildSummary = (list: FactorInfo[]) => ({
    stat: list.find((item) => item.category === 'stat') || null,
    distance:
      list.find(
        (item) => item.category === 'aptitude' || item.category === 'distance',
      ) || null,
    unique: list.find((item) => item.category === 'unique') || null,
    white_count: list.filter((item) => item.category === 'white').length,
  });

  const cardName =
    UMDB.cards?.[cardId]?.name ||
    UMDB.charas?.[charaId]?.name ||
    `马娘 ${charaId || cardId}`;
  const parent1Name =
    (parent1CardId && UMDB.cards?.[parent1CardId]?.name) ||
    (parent1CharaId && UMDB.charas?.[parent1CharaId]?.name) ||
    '父辈 1';
  const parent2Name =
    (parent2CardId && UMDB.cards?.[parent2CardId]?.name) ||
    (parent2CharaId && UMDB.charas?.[parent2CharaId]?.name) ||
    '父辈 2';

  return {
    selection_id: `bili:${roleId}:${cardId}`,
    source: 'rental',
    viewer_id: viewerId,
    owner_name: `ID ${roleId}`,
    instance_id: cardId,
    card_id: cardId,
    chara_id: charaId,
    name: cardName,
    rank: 0,
    rank_score: 0,
    rarity: 3,
    talent_level: 0,
    race_cloth_id: 0,
    scenario_id: 0,
    running_style: 0,
    stats: { speed: 0, stamina: 0, power: 0, guts: 0, wiz: 0 },
    win_saddle_ids: [],
    factors: selfFactors,
    factor_summary: buildSummary(selfFactors),
    ancestors: [
      {
        position_id: 10,
        card_id: parent1CardId,
        chara_id: parent1CharaId,
        race_cloth_id: 0,
        rarity: parent1CardId ? 3 : 0,
        name: parent1Name,
        win_saddle_ids: [],
        factors: parent1Factors,
        factor_summary: buildSummary(parent1Factors),
      },
      {
        position_id: 20,
        card_id: parent2CardId,
        chara_id: parent2CharaId,
        race_cloth_id: 0,
        rarity: parent2CardId ? 3 : 0,
        name: parent2Name,
        win_saddle_ids: [],
        factors: parent2Factors,
        factor_summary: buildSummary(parent2Factors),
      },
    ],
    biliOrigin: true,
    roleId,
    winRaceCount: Number(record.hero_card?.win_race_count || 0),
    iconUrl: normalizeBilibiliImageUrl(record.hero_card?.icon_url),
    parentIconUrls: [
      normalizeBilibiliImageUrl(record.hero_card?.icon_url_f),
      normalizeBilibiliImageUrl(record.hero_card?.icon_url_m),
    ],
    supportCard: record.support_card,
    biliFactors: factorsList,
  };
}

/**
 * Convert a StoredSuccessionPlayer (from local scrape DB) into a
 * Dashboard['parents'][number] so BreedingLibraryApp can list and filter
 * own, rental, and scraped horses uniformly.
 */
export function storedPlayerToDashboardParent(player: {
  viewerId: string;
  name: string;
  practicePartner: Record<string, any>;
}): Dashboard['parents'][number] | null {
  const row = player.practicePartner;
  if (!row || typeof row !== 'object') return null;
  const cardId = Number(row.card_id || 0);
  const instanceId = Number(row.trained_chara_id || 0);
  if (!cardId) return null;
  const charaId = Number(row.chara_id || Math.floor(cardId / 100));
  const viewerId = Number(player.viewerId || row.viewer_id || 0);

  const normalizeRowFactors = (rawFactors: unknown): FactorInfo[] => {
    if (!Array.isArray(rawFactors)) return [];
    return rawFactors.flatMap((entry: any) => {
      const id = Number(entry?.factor_id ?? entry?.id ?? 0);
      if (!id) return [];
      const groupId = Number(entry?.factor_group_id || Math.floor(id / 100));
      const stars = clampStars(Number(entry?.rarity ?? entry?.stars ?? id % 10));
      let category: FactorInfo['category'] = 'white';
      let factorType = 4;
      let name = String(entry?.name || '');
      if (BLUE_GROUP_ID_TO_KEY[groupId]) {
        category = 'stat';
        factorType = 1;
        name = name || BLUE_GROUP_ID_TO_KEY[groupId].name;
      } else if (GROUP_ID_TO_APTITUDE_KEY[groupId]) {
        category = 'aptitude';
        factorType = 2;
        name = name || UMDB.successionFactorMeta?.[id]?.name || `适性 ${groupId}`;
      } else if (groupId >= 1000 && groupId < 2000) {
        category = 'unique';
        factorType = 3;
        name = name || UMDB.successionFactorMeta?.[id]?.name || `固有 ${groupId}`;
      } else {
        const meta = UMDB.successionFactorMeta?.[id];
        factorType = meta?.factorType ?? 4;
        name = name || meta?.name || `因子 ${groupId}`;
      }
      return [
        {
          id,
          name,
          stars,
          category,
          factor_type: factorType,
          factor_group_id: groupId,
        },
      ];
    });
  };

  const buildSummary = (list: FactorInfo[]) => ({
    stat: list.find((item) => item.category === 'stat') || null,
    distance:
      list.find(
        (item) => item.category === 'aptitude' || item.category === 'distance',
      ) || null,
    unique: list.find((item) => item.category === 'unique') || null,
    white_count: list.filter((item) => item.category === 'white').length,
  });

  const selfFactors = normalizeRowFactors(row.factor_info_array ?? row.factors);
  const rawAncestors = Array.isArray(row.succession_chara_array)
    ? row.succession_chara_array
    : [];
  const preferredAncestors = rawAncestors.filter(
    (item: any) =>
      Number(item?.position_id) === 10 || Number(item?.position_id) === 20,
  );
  const pickedAncestors = (
    preferredAncestors.length >= 2 ? preferredAncestors : rawAncestors
  )
    .slice(0, 2)
    .map((anc: any, index: number) => {
      const positionId = Number(anc?.position_id || (index === 0 ? 10 : 20));
      const ancCardId = Number(anc?.card_id || 0);
      const ancCharaId = Number(
        anc?.chara_id || (ancCardId ? Math.floor(ancCardId / 100) : 0),
      );
      const ancFactors = normalizeRowFactors(
        anc?.factor_info_array ?? anc?.factors,
      );
      return {
        position_id: positionId,
        instance_id:
          Number(
            anc?.trained_chara_id ||
              anc?.owner_trained_chara_id ||
              (positionId === 10 && row.succession_trained_chara_id_1) ||
              (positionId === 20 && row.succession_trained_chara_id_2),
          ) || undefined,
        viewer_id: Number(anc?.owner_viewer_id || anc?.viewer_id) || undefined,
        card_id: ancCardId,
        chara_id: ancCharaId,
        race_cloth_id: Number(anc?.race_cloth_id || 0),
        rarity: Number(anc?.rarity || 0),
        name:
          UMDB.cards?.[ancCardId]?.name ||
          UMDB.charas?.[ancCharaId]?.name ||
          `马娘 ${ancCharaId}`,
        win_saddle_ids: Array.isArray(anc?.win_saddle_id_array)
          ? anc.win_saddle_id_array.map(Number).filter(Boolean)
          : [],
        factors: ancFactors,
        factor_summary: buildSummary(ancFactors),
      };
    });

  return {
    selection_id: `rental:${viewerId}:${instanceId}`,
    source: 'rental',
    viewer_id: viewerId,
    owner_name: player.name || `玩家 ${player.viewerId}`,
    instance_id: instanceId,
    card_id: cardId,
    chara_id: charaId,
    name:
      UMDB.cards?.[cardId]?.name ||
      UMDB.charas?.[charaId]?.name ||
      `马娘 ${charaId}`,
    rank: Number(row.rank || 0),
    rank_score: Number(row.rank_score || row.final_grade || 0),
    rarity: Number(row.rarity || 0),
    talent_level: Number(row.talent_level || 0),
    race_cloth_id: Number(row.race_cloth_id || 0),
    scenario_id: Number(row.scenario_id || 0),
    running_style: Number(row.running_style || 0),
    stats: {
      speed: Number(row.speed || 0),
      stamina: Number(row.stamina || 0),
      power: Number(row.power ?? row.pow ?? 0),
      guts: Number(row.guts || 0),
      wiz: Number(row.wiz || 0),
    },
    win_saddle_ids: Array.isArray(row.win_saddle_id_array)
      ? row.win_saddle_id_array.map(Number).filter(Boolean)
      : [],
    factors: selfFactors,
    factor_summary: buildSummary(selfFactors),
    ancestors: pickedAncestors,
  };
}

export const BILIBILI_MAX_FACTOR_FILTERS_PER_COLOR = 3;

export type PositionSearchMinimumRequirement = {
  self?: {
    type: AptitudeFactorKey;
    minStars: number;
  };
  parents?: Partial<Record<AptitudeFactorKey, number>>;
  combined?: Partial<Record<AptitudeFactorKey, number>>;
};

export type ExtraRedFactorFilter = {
  type: AptitudeFactorKey;
  minSelfStars?: number;
  minTotalStars?: number;
};

export type ExtraBlueFactorFilter = {
  type: BlueFactorKey;
  minSelfStars?: number;
  minTotalStars?: number;
};

/**
 * Build Bilibili `hero_card/search` query params from a SuccessionPlanner
 * candidate position (character / fixed costume, downstream minimum red factor
 * requirements, plus optional user-added red/blue factor filters).
 */
export function buildBilibiliSearchForPosition(position: {
  umaId: number;
  fixedCardId?: number;
  factor?: {
    type: AptitudeFactorKey;
    stars: number;
    free?: boolean;
    unconstrained?: boolean;
  };
  minimumDemand?: Partial<Record<AptitudeFactorKey, number>>;
  minimumRequirement?: PositionSearchMinimumRequirement;
  extraRedFilters?: ExtraRedFactorFilter[];
  extraBlueFilters?: ExtraBlueFactorFilter[];
  availableCardIds?: number[];
  filterFollowReachLimit?: 0 | 1;
  pageNum?: number;
  pageSize?: number;
}): BilibiliUmaSearchParams {
  const cardIds = position.fixedCardId
    ? [position.fixedCardId]
    : (position.availableCardIds && position.availableCardIds.length > 0
        ? position.availableCardIds
        : Object.keys(UMDB.cards || {})
            .map(Number)
            .filter((id) => id > 0 && Math.floor(id / 100) === position.umaId));

  // Track max self_rarity and max total rarity per factor num cleanly while
  // preserving insertion order for deterministic requests and tests.
  const redSelfMap = new Map<number, number>();
  const redTotalMap = new Map<number, number>();
  const redOrder: number[] = [];
  const recordRed = (num: number, selfStars?: number, totalStars?: number) => {
    if (!num) return;
    if (!redOrder.includes(num)) redOrder.push(num);
    if (selfStars && selfStars > 0) {
      const clamped = Math.min(3, Math.trunc(selfStars));
      redSelfMap.set(num, Math.max(redSelfMap.get(num) || 0, clamped));
    }
    if (totalStars && totalStars > 0) {
      const clamped = Math.min(9, Math.trunc(totalStars));
      redTotalMap.set(num, Math.max(redTotalMap.get(num) || 0, clamped));
    }
  };

  if (position.minimumRequirement) {
    const req = position.minimumRequirement;
    const selfType = req.self?.type;
    const selfMin = req.self ? Math.min(3, Math.max(1, req.self.minStars)) : 0;
    if (selfType && selfMin > 0) {
      const groupId = APTITUDE_KEY_TO_GROUP_ID[selfType];
      const combinedStars = Number(req.combined?.[selfType] || 0);
      const parentStars = Number(req.parents?.[selfType] || 0);
      const totalNeeded = Math.max(
        combinedStars,
        parentStars > 0 ? selfMin + parentStars : 0,
      );
      recordRed(groupId, selfMin, totalNeeded > selfMin ? totalNeeded : undefined);
    }

    const otherTypes = new Set<AptitudeFactorKey>([
      ...(Object.keys(req.parents || {}) as AptitudeFactorKey[]),
      ...(Object.keys(req.combined || {}) as AptitudeFactorKey[]),
    ]);
    otherTypes.forEach((key) => {
      if (key === selfType) return;
      const need = Math.max(
        Number(req.combined?.[key] || 0),
        Number(req.parents?.[key] || 0),
      );
      if (need <= 0) return;
      const groupId = APTITUDE_KEY_TO_GROUP_ID[key];
      const cap = selfType ? 6 : 9;
      recordRed(groupId, undefined, Math.min(cap, need));
    });
  } else {
    const selfType =
      position.factor &&
      !position.factor.free &&
      !position.factor.unconstrained
        ? position.factor.type
        : undefined;

    if (selfType && position.factor) {
      const groupId = APTITUDE_KEY_TO_GROUP_ID[selfType];
      const parentMinStars = Number(position.minimumDemand?.[selfType] || 0);
      recordRed(
        groupId,
        1,
        parentMinStars > 0 ? Math.min(9, 1 + parentMinStars) : undefined,
      );
    }

    Object.entries(position.minimumDemand || {}).forEach(([key, stars]) => {
      const minStars = Number(stars || 0);
      if (minStars <= 0 || key === selfType) return;
      const groupId = APTITUDE_KEY_TO_GROUP_ID[key as AptitudeFactorKey];
      recordRed(groupId, undefined, Math.min(6, minStars));
    });
  }

  (position.extraRedFilters || []).forEach((filter) => {
    const groupId = APTITUDE_KEY_TO_GROUP_ID[filter.type];
    recordRed(groupId, filter.minSelfStars, filter.minTotalStars);
  });

  const redValues: Array<{ num: number; rarity?: number; self_rarity?: number }> =
    [];
  redOrder.forEach((num) => {
    const selfStars = redSelfMap.get(num);
    const totalStars = redTotalMap.get(num);
    if (selfStars) redValues.push({ num, self_rarity: selfStars });
    if (totalStars && (!selfStars || totalStars > selfStars)) {
      redValues.push({ num, rarity: totalStars });
    }
  });

  const blueSelfMap = new Map<number, number>();
  const blueTotalMap = new Map<number, number>();
  const blueOrder: number[] = [];
  (position.extraBlueFilters || []).forEach((filter) => {
    const groupId = BLUE_KEY_TO_GROUP_ID[filter.type];
    if (!groupId) return;
    if (!blueOrder.includes(groupId)) blueOrder.push(groupId);
    if (filter.minSelfStars && filter.minSelfStars > 0) {
      blueSelfMap.set(
        groupId,
        Math.max(
          blueSelfMap.get(groupId) || 0,
          Math.min(3, Math.trunc(filter.minSelfStars)),
        ),
      );
    }
    if (filter.minTotalStars && filter.minTotalStars > 0) {
      blueTotalMap.set(
        groupId,
        Math.max(
          blueTotalMap.get(groupId) || 0,
          Math.min(9, Math.trunc(filter.minTotalStars)),
        ),
      );
    }
  });

  const blueValues: Array<{ num: number; rarity?: number; self_rarity?: number }> =
    [];
  blueOrder.forEach((num) => {
    const selfStars = blueSelfMap.get(num);
    const totalStars = blueTotalMap.get(num);
    if (selfStars) blueValues.push({ num, self_rarity: selfStars });
    if (totalStars && (!selfStars || totalStars > selfStars)) {
      blueValues.push({ num, rarity: totalStars });
    }
  });

  const cappedBlueValues = blueValues.slice(
    0,
    BILIBILI_MAX_FACTOR_FILTERS_PER_COLOR,
  );
  const cappedRedValues = redValues.slice(
    0,
    BILIBILI_MAX_FACTOR_FILTERS_PER_COLOR,
  );

  const factorFilters: BilibiliUmaFactorFilter[] = [];
  if (cappedBlueValues.length)
    factorFilters.push({ type: 1, values: cappedBlueValues });
  if (cappedRedValues.length)
    factorFilters.push({ type: 2, values: cappedRedValues });

  return {
    cardIds: cardIds.length > 0 ? cardIds : undefined,
    filterFollowReachLimit: position.filterFollowReachLimit ?? 1,
    factorFilters,
    pageNum: position.pageNum ?? 1,
    pageSize: position.pageSize ?? 20,
  };
}

export function getBilibiliUmaBridge() {
  return window.electron?.bilibiliUma;
}
