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

export const BLUE_GROUP_ID_TO_KEY: Record<
  number,
  { key: 'speed' | 'stamina' | 'power' | 'guts' | 'wisdom'; name: string }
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
        card_id: 0,
        chara_id: 0,
        race_cloth_id: 0,
        rarity: 0,
        name: '父辈 1',
        win_saddle_ids: [],
        factors: parent1Factors,
        factor_summary: buildSummary(parent1Factors),
      },
      {
        position_id: 20,
        card_id: 0,
        chara_id: 0,
        race_cloth_id: 0,
        rarity: 0,
        name: '父辈 2',
        win_saddle_ids: [],
        factors: parent2Factors,
        factor_summary: buildSummary(parent2Factors),
      },
    ],
    biliOrigin: true,
    roleId,
    winRaceCount: Number(record.hero_card?.win_race_count || 0),
    iconUrl: record.hero_card?.icon_url,
    parentIconUrls: [
      record.hero_card?.icon_url_f,
      record.hero_card?.icon_url_m,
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
      const ancCardId = Number(anc?.card_id || 0);
      const ancCharaId = Number(
        anc?.chara_id || (ancCardId ? Math.floor(ancCardId / 100) : 0),
      );
      const ancFactors = normalizeRowFactors(
        anc?.factor_info_array ?? anc?.factors,
      );
      return {
        position_id: Number(anc?.position_id || (index === 0 ? 10 : 20)),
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

/**
 * Build Bilibili `hero_card/search` query params from a SuccessionPlanner
 * candidate position (character / fixed costume, self red factor, and parent
 * red factor demands).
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

  const redValues: Array<{ num: number; rarity?: number; self_rarity?: number }> =
    [];
  const selfType =
    position.factor &&
    !position.factor.free &&
    !position.factor.unconstrained
      ? position.factor.type
      : undefined;

  if (selfType && position.factor) {
    const groupId = APTITUDE_KEY_TO_GROUP_ID[selfType];
    const parentMinStars = Number(position.minimumDemand?.[selfType] || 0);
    // Local matching checks self red factor type (any 1..3★) plus direct
    // parents' minimum star demand.
    redValues.push({
      num: groupId,
      self_rarity: 1,
    });
    if (parentMinStars > 0) {
      redValues.push({
        num: groupId,
        rarity: Math.min(9, 1 + parentMinStars),
      });
    }
  }

  Object.entries(position.minimumDemand || {}).forEach(([key, stars]) => {
    const minStars = Number(stars || 0);
    if (minStars <= 0 || key === selfType) return;
    const groupId = APTITUDE_KEY_TO_GROUP_ID[key as AptitudeFactorKey];
    if (groupId) {
      redValues.push({ num: groupId, rarity: Math.min(6, minStars) });
    }
  });

  const factorFilters: BilibiliUmaFactorFilter[] = redValues.length
    ? [{ type: 2, values: redValues }]
    : [];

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
