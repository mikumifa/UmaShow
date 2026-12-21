import {
  extractBilibiliCookieFromPoll,
  normalizeBilibiliCookie,
  signBilibiliUmaParams,
} from 'main/handle/BilibiliUmaProtocol';
import {
  adaptBilibiliRecordToDashboardParent,
  buildBilibiliSearchForPosition,
  registerBilibiliHeroCardIcons,
  resolveBilibiliCardIdFromIconUrl,
} from './bilibiliUmaLibrary';
import {
  FAVORITE_PARENTS_STORAGE_KEY,
  isHorseFavorited,
  listFavoriteHorses,
  toggleFavoriteHorse,
} from './favoriteParents';
import { qrSvgPath } from './qrcodeSvg';
import {
  clearPendingScanItems,
  enqueueSuccessionPlayerScan,
  parsePlayerIdsInput,
  resetScanQueueForTests,
} from './successionScanQueue';

describe('BilibiliUmaProtocol', () => {
  test('computes deterministic MD5 signature matching game.bilibili.com/tool/pd', () => {
    const signed = signBilibiliUmaParams(
      { page_num: 1, page_size: 20 },
      1700000000000,
      'test-nonce-1234',
    );
    expect(signed.appkey).toBe('d053991039404237a44023da011d3e08');
    expect(signed.ts).toBe(1700000000000);
    expect(signed.nonce).toBe('test-nonce-1234');
    expect(String(signed.sign)).toMatch(/^[0-9a-f]{32}$/);

    // Identical inputs in different key order yield identical signature
    const signed2 = signBilibiliUmaParams(
      { page_size: 20, page_num: 1 },
      1700000000000,
      'test-nonce-1234',
    );
    expect(signed2.sign).toBe(signed.sign);
  });

  test('normalizes cookie header and extracts SESSDATA + DedeUserID from poll URL/headers', () => {
    const normalized = normalizeBilibiliCookie(
      'Cookie: SESSDATA=abc%2C123; bili_jct=csrf1; DedeUserID=987654; ignore=1',
    );
    expect(normalized.dedeUserId).toBe('987654');
    expect(normalized.cookie).toContain('SESSDATA=abc%2C123');
    expect(normalized.cookie).toContain('bili_jct=csrf1');

    const extracted = extractBilibiliCookieFromPoll(
      'https://passport.biligame.com/x/passport-login/web/crossDomain?DedeUserID=4242&SESSDATA=sess_val&bili_jct=jct_val',
      { 'set-cookie': ['sid=extra123; Path=/; HttpOnly'] },
    );
    expect(extracted.dedeUserId).toBe('4242');
    expect(extracted.cookie).toContain('SESSDATA=sess_val');
    expect(extracted.cookie).toContain('sid=extra123');
  });
});

describe('bilibiliUmaLibrary adapter', () => {
  test('adapts Bilibili hero_card record to Dashboard parent with self and parent factor split', () => {
    const adapted = adaptBilibiliRecordToDashboardParent({
      role_id: '245749415802',
      hero_card: {
        card_id: 100101,
        icon_url: 'https://example.test/icon.png',
        icon_url_f: 'https://example.test/f.png',
        icon_url_m: 'https://example.test/m.png',
        win_race_count: 18,
        factors: [
          {
            factor_id: 103,
            type: 1,
            num: 1,
            name: '速度',
            rarity: 3,
            total_rarity: 9,
          },
          {
            factor_id: 3303,
            type: 2,
            num: 33,
            name: '中距离',
            rarity: 3,
            total_rarity: 7,
          },
          {
            factor_id: 1000102,
            type: 3,
            num: 10001,
            name: '固有',
            rarity: 2,
            total_rarity: 5,
          },
        ],
      },
    });

    expect(adapted.roleId).toBe('245749415802');
    expect(adapted.viewer_id).toBe(245749415802);
    expect(adapted.card_id).toBe(100101);
    expect(adapted.chara_id).toBe(1001);
    expect(adapted.winRaceCount).toBe(18);
    expect(adapted.factor_summary.stat?.stars).toBe(3);
    expect(adapted.factor_summary.distance?.stars).toBe(3);
    // Speed total 9 = self 3 + p1 3 + p2 3
    expect(adapted.ancestors[0].factor_summary.stat?.stars).toBe(3);
    expect(adapted.ancestors[1].factor_summary.stat?.stars).toBe(3);
    // Middle total 7 = self 3 + p1 3 + p2 1
    expect(adapted.ancestors[0].factor_summary.distance?.stars).toBe(3);
    expect(adapted.ancestors[1].factor_summary.distance?.stars).toBe(1);
  });

  test('resolves parent icon_url_f / icon_url_m to local card_id via hero_cards map', () => {
    registerBilibiliHeroCardIcons([
      {
        card_id: 100201,
        icon_url:
          'https://i0.hdslb.com/bfs/game/player/tools/uma/abcdef1234567890aaaa.png',
      },
      {
        card_id: 100301,
        icon_url:
          'http://i1.hdslb.com/bfs/game/player/tools/uma/fedcba0987654321bbbb.png',
      },
    ]);
    expect(
      resolveBilibiliCardIdFromIconUrl(
        'http://i2.hdslb.com/bfs/game/player/tools/uma/abcdef1234567890aaaa.png@120w.webp',
      ),
    ).toBe(100201);

    const adapted = adaptBilibiliRecordToDashboardParent({
      role_id: '904966301279',
      hero_card: {
        card_id: 100101,
        icon_url: 'https://i0.hdslb.com/bfs/game/player/tools/uma/self111111111111.png',
        icon_url_f:
          'http://i1.hdslb.com/bfs/game/player/tools/uma/abcdef1234567890aaaa.png',
        icon_url_m:
          'https://i0.hdslb.com/bfs/game/player/tools/uma/fedcba0987654321bbbb.png',
        win_race_count: 26,
        factors: [],
      },
    });
    expect(adapted.ancestors[0].card_id).toBe(100201);
    expect(adapted.ancestors[0].chara_id).toBe(1002);
    expect(adapted.ancestors[1].card_id).toBe(100301);
    expect(adapted.ancestors[1].chara_id).toBe(1003);
  });

  test('builds position search params respecting fixed costume and red factor requirements', () => {
    const unfixed = buildBilibiliSearchForPosition({
      umaId: 1001,
      availableCardIds: [100101, 100102],
      factor: { type: 'middle', stars: 3 },
      minimumDemand: { middle: 4, turf: 3 },
      pageNum: 2,
    });
    expect(unfixed.cardIds).toEqual([100101, 100102]);
    expect(unfixed.pageNum).toBe(2);
    expect(unfixed.factorFilters).toEqual([
      {
        type: 2,
        values: [
          { num: 33, self_rarity: 1 },
          { num: 33, rarity: 5 },
          { num: 11, rarity: 3 },
        ],
      },
    ]);

    const fixed = buildBilibiliSearchForPosition({
      umaId: 1001,
      fixedCardId: 100102,
      availableCardIds: [100101, 100102],
      factor: { type: 'middle', stars: 3, unconstrained: true },
    });
    expect(fixed.cardIds).toEqual([100102]);
    expect(fixed.factorFilters).toEqual([]);

    const minReqSearch = buildBilibiliSearchForPosition({
      umaId: 1026,
      availableCardIds: [102601],
      minimumRequirement: {
        self: { type: 'dirt', minStars: 2 },
        parents: { dirt: 5 },
        combined: { dirt: 8 },
      },
      extraRedFilters: [
        { type: 'dirt', minSelfStars: 3 },
        { type: 'short', minTotalStars: 3 },
      ],
      extraBlueFilters: [{ type: 'speed', minTotalStars: 6 }],
    });
    expect(minReqSearch.factorFilters).toEqual([
      {
        type: 1,
        values: [{ num: 1, rarity: 6 }],
      },
      {
        type: 2,
        values: [
          { num: 12, self_rarity: 3 },
          { num: 12, rarity: 8 },
          { num: 31, rarity: 3 },
        ],
      },
    ]);

    const cappedSearch = buildBilibiliSearchForPosition({
      umaId: 1026,
      availableCardIds: [102601],
      minimumRequirement: {
        self: { type: 'short', minStars: 1 },
        parents: { dirt: 1 },
        combined: { short: 2, dirt: 1 },
      },
      extraRedFilters: [{ type: 'turf', minTotalStars: 1 }],
      extraBlueFilters: [
        { type: 'speed', minTotalStars: 1 },
        { type: 'stamina', minTotalStars: 1 },
        { type: 'power', minTotalStars: 1 },
        { type: 'guts', minTotalStars: 1 },
      ],
    });
    expect(
      cappedSearch.factorFilters?.find((f) => f.type === 2)?.values.length,
    ).toBe(3);
    expect(
      cappedSearch.factorFilters?.find((f) => f.type === 1)?.values.length,
    ).toBe(3);
  });
});

describe('qrcodeSvg', () => {
  test('generates valid SVG path data for Bilibili Passport QR URLs', () => {
    const qr = qrSvgPath(
      'https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=abcdef1234567890&from=main-fe-header',
    );
    expect(qr.viewBox).toMatch(/^0 0 \d+ \d+$/);
    const size = Number(qr.viewBox.split(' ')[2]);
    expect(size).toBeGreaterThanOrEqual(29);
    expect(qr.path.startsWith('M')).toBe(true);
    expect(qr.path.length).toBeGreaterThan(200);
  });
});

describe('favoriteParents store', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test.each(['own', 'rental'] as const)(
    'favorites each %s training instance independently',
    (source) => {
      const first = {
        selectionId: `${source}:123:1`,
        viewerId: 123,
        cardId: 105101,
        source,
      };
      const second = { ...first, selectionId: `${source}:123:2` };
      const entries = () =>
        Object.fromEntries(
          listFavoriteHorses().map((entry) => [entry.key, entry]),
        );
      expect(toggleFavoriteHorse(first)).toBe(true);
      expect(isHorseFavorited(entries(), second)).toBe(false);
      expect(toggleFavoriteHorse(second)).toBe(true);
      expect(toggleFavoriteHorse(first)).toBe(false);
      expect(isHorseFavorited(entries(), first)).toBe(false);
      expect(isHorseFavorited(entries(), second)).toBe(true);
      if (source === 'own') {
        expect(toggleFavoriteHorse({ ...second, selectionId: 'own:0:2' })).toBe(
          false,
        );
        expect(listFavoriteHorses()).toHaveLength(0);
      }
    },
  );

  test('toggles favorites and matches across selectionId and viewerId+cardId', () => {
    const added = toggleFavoriteHorse({
      selection_id: 'rental:123456:100101',
      viewer_id: 123456,
      card_id: 100101,
      chara_id: 1001,
      name: '特别周',
      owner_name: '好友A',
      source: 'rental',
    });
    expect(added).toBe(true);
    expect(localStorage.getItem(FAVORITE_PARENTS_STORAGE_KEY)).toBeTruthy();

    const entries = Object.fromEntries(
      listFavoriteHorses().map((entry) => [entry.key, entry]),
    );
    expect(
      isHorseFavorited(entries, { selection_id: 'rental:123456:100101' }),
    ).toBe(true);
    // Also matches a Bilibili-adapted record for the same player & card
    expect(
      isHorseFavorited(entries, {
        selection_id: 'bili:123456:100101',
        viewer_id: 123456,
        card_id: 100101,
      }),
    ).toBe(true);

    const removed = toggleFavoriteHorse({
      selection_id: 'bili:123456:100101',
      viewer_id: 123456,
      card_id: 100101,
    });
    expect(removed).toBe(false);
    expect(listFavoriteHorses()).toHaveLength(0);
  });
});

describe('successionScanQueue', () => {
  beforeEach(() => {
    resetScanQueueForTests();
  });

  test('parses player IDs and supports incremental non-duplicate enqueue', async () => {
    expect(
      parsePlayerIdsInput('245749415802, 426751416382\n245749415802 abc'),
    ).toEqual(['245749415802', '426751416382']);

    const scanMock = jest.fn(async (_accountId: string, viewerId: string) => ({
      players: [
        {
          viewerId,
          name: `玩家${viewerId}`,
          practicePartner: {},
          userInfo: {},
          fetchedAt: '',
        },
      ],
      added: [{ viewerId, name: `玩家${viewerId}` }],
      skipped: [],
      errors: [],
    }));
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        successionPlayerScan: {
          list: jest.fn().mockResolvedValue([]),
          scan: scanMock,
          clear: jest.fn().mockResolvedValue([]),
          importPlayers: jest
            .fn()
            .mockResolvedValue({ players: [], importedCount: 0 }),
          onProgress: jest.fn(() => () => {}),
        },
      },
    });

    const first = enqueueSuccessionPlayerScan(
      'acc-1',
      '111111111\n222222222',
      true,
    );
    expect(first).toEqual({ addedCount: 2, duplicateCount: 0 });
    // Incrementally add more IDs while running (duplicate ignored, new ID appended)
    const second = enqueueSuccessionPlayerScan(
      'acc-1',
      '222222222\n333333333',
      true,
    );
    expect(second.addedCount).toBeGreaterThanOrEqual(1);

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(scanMock).toHaveBeenCalledWith('acc-1', '111111111', true);
    expect(scanMock).toHaveBeenCalledWith('acc-1', '222222222', true);
    expect(scanMock).toHaveBeenCalledWith('acc-1', '333333333', true);
    clearPendingScanItems();
  });
});
