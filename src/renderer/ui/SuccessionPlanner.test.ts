import React from 'react';
import { act, fireEvent, render, within } from '@testing-library/react';
import SuccessionPlannerPage, {
  candidateMatchesExtraFactorFilters,
  capturedFactorBaseProbability,
  capturedFactorInheritanceProbability,
  capturedFactorTargetProbability,
  capturedDetailFactorOrder,
  capturedBlueFactorMinimumsSatisfied,
  capturedBlueFactorMinimumSlotCount,
  capturedBlueFactorTotals,
  capturedMemberMatchesSlotConstraint,
  matchesTrainedInstanceLock,
  capturedReuseCombinationValid,
  capturedReusePairPolicy,
  lineageBranchKey,
  unorderedLineagePairKey,
  capturedTraversalCandidates,
  capturedSelectedSkillFactorCount,
  capturedScenarioFactors,
  capturedUmaMatchesGeneratedCandidate,
  combinedSkillTargetProbability,
  compareCombinedProbabilityPriority,
  computeDesignMinimumRequirements,
  detailedCommonG1Count,
  isLegacyDefaultInheritanceAptitude,
  lineageSlotExcludedUmaIds,
  mergeScannedSuccessionPlayers,
  normalizeSuccessionIndex,
  parentPairCompatibilityTotal,
  parentFactorFiltersToExtraSearchFilters,
  parentUmaIdsMatchRequired,
  positionMinimumRequirementParts,
  probabilityAtLeastOnce,
  summarizeAlternativeFactorDemand,
  visibleCompleteDesignBranches,
  winSaddleCompatibilityBonus,
} from './SuccessionPlanner';

describe('legacy inheritance aptitude defaults', () => {
  test('removes the old dirt and mile defaults only before migration', () => {
    expect(isLegacyDefaultInheritanceAptitude('dirt', false)).toBe(true);
    expect(isLegacyDefaultInheritanceAptitude('mile', false)).toBe(true);
    expect(isLegacyDefaultInheritanceAptitude('middle', false)).toBe(false);
    expect(isLegacyDefaultInheritanceAptitude('dirt', true)).toBe(false);
    expect(isLegacyDefaultInheritanceAptitude('mile', true)).toBe(false);
  });
});

describe('compareCombinedProbabilityPriority', () => {
  test('includes configured skills in the comprehensive probability', () => {
    expect(combinedSkillTargetProbability(0.5, [0.2, 0.4])).toBeCloseTo(0.04);
    expect(combinedSkillTargetProbability(0.4, [0.8])).toBeCloseTo(0.32);
  });

  test('compares the comprehensive probability including configured skills', () => {
    expect(compareCombinedProbabilityPriority(0.6, [0.1], 0.5, [1])).toBe(1);
  });

  test('uses configured skill order when comprehensive probabilities tie', () => {
    expect(
      compareCombinedProbabilityPriority(0.5, [0.4, 0.1], 0.5, [0.3, 0.9]),
    ).toBe(1);
    expect(
      compareCombinedProbabilityPriority(0.5, [0.4, 0.2], 0.5, [0.4, 0.1]),
    ).toBe(1);
    expect(compareCombinedProbabilityPriority(0.5, [0.4], 0.5, [0.4])).toBe(0);
  });
});

describe('winSaddleCompatibilityBonus', () => {
  test('adds the two parent comparisons instead of doubling one estimate', () => {
    expect(winSaddleCompatibilityBonus([2, 5])).toBe(21);
    expect(winSaddleCompatibilityBonus([0, 5])).toBe(15);
  });
});

describe('parentPairCompatibilityTotal', () => {
  test('adds three compatibility points for every G1 shared by both parents', () => {
    expect(parentPairCompatibilityTotal(14, 2)).toBe(20);
  });
});

const trainedUma = (
  trainedCharaId: number,
  cardId: number,
  factorId: number,
  parents: any[] = [],
  winSaddleIds: number[] = [],
) => ({
  trained_chara_id: trainedCharaId,
  card_id: cardId,
  factor_info_array: [{ factor_id: factorId }],
  succession_chara_array: parents,
  win_saddle_id_array: winSaddleIds,
});

describe('lineage order and user locks', () => {
  test('ignores sibling order while preserving records and ancestry', () => {
    const a = lineageBranchKey('own:1', [['a'], ['b']]);
    const b = lineageBranchKey('rental:2', [['c'], ['d']]);
    const key = unorderedLineagePairKey(a, b);
    expect(unorderedLineagePairKey(b, a)).toBe(key);
    expect(lineageBranchKey('own:1', [['b'], ['a']])).toBe(a);
    expect(lineageBranchKey('own:3', [['a'], ['b']])).not.toBe(a);
    expect(
      unorderedLineagePairKey(
        lineageBranchKey('own:1', [['a'], ['c']]),
        lineageBranchKey('rental:2', [['b'], ['d']]),
      ),
    ).not.toBe(key);
  });

  test('shows one unlocked result for an own and rental pair with asymmetric routes', async () => {
    jest.useFakeTimers();
    const previousElectron = (window as any).electron;
    const ancestors = [
      { ...trainedUma(3, 101001, 3103), position_id: 10 },
      { ...trainedUma(4, 105301, 3103), position_id: 20 },
    ];
    (window as any).electron = {
      utils: { getUmaDatabase: async () => ({ cards: {}, skills: {} }) },
      ipcRenderer: { on: () => () => {}, sendMessage: () => {} },
      packetListener: {
        getSuccessionIndex: async () => ({
          viewerId: 1,
          data: {
            trained_chara: [trainedUma(1, 105101, 3102, ancestors)],
            succession_trained_chara_data: {
              summary_user_info_array: [{ viewer_id: 9, friend_state: 3 }],
              succession_trained_chara_array: [
                { ...trainedUma(2, 100501, 3102, ancestors), viewer_id: 9 },
              ],
            },
          },
        }),
      },
    };
    const storageKey = 'uma-tools:succession-planner:v1';
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          targetId: 1010,
          lineage: {},
          routes: {
            paternal: 'short-mile-middle-dirt',
            maternal: 'mile-middle-dirt',
          },
          capturedReuseMode: 'parents',
          inheritanceAptitudes: ['short'],
          inheritanceAptitudeDefaultsMigrated: true,
        }),
      );
      const { getByRole, container } = render(
        React.createElement<{ embedded: boolean }>(SuccessionPlannerPage, {
          embedded: true,
        }),
      );
      await act(async () => {
        await Promise.resolve();
      });
      fireEvent.click(getByRole('button', { name: /计算最优种马路线/ }));
      for (let step = 0; step < 5; step += 1) {
        act(() => {
          jest.runAllTimers();
        });
      }
      const results = container.querySelectorAll('.successionOptimalResult');
      expect(results).toHaveLength(1);
      expect(results[0].textContent).toContain('西野花');
      expect(results[0].textContent).toContain('富士奇石');
      expect(results[0].textContent).not.toContain('已锁定');
      for (const code of ['A', 'B', 'AA', 'AB', 'BA', 'BB']) {
        expect(
          results[0].querySelector(`[aria-label="查看${code}位更多选择"]`),
        ).toBeTruthy();
      }
    } finally {
      window.localStorage.removeItem(storageKey);
      (window as any).electron = previousElectron;
      jest.useRealTimers();
    }
  });
});

describe('capturedReuseCombinationValid', () => {
  const branch = (
    parentId: number,
    parentSource: 'own' | 'rental' | 'planned',
    selectionIds: string[],
    sources: Array<'own' | 'rental'>,
    umaIds: number[],
  ) => ({ parentId, parentSource, selectionIds, sources, umaIds });

  test('rejects only two borrowed direct parents', () => {
    expect(
      capturedReuseCombinationValid(
        branch(1001, 'own', ['own:0:1'], ['own'], [1001, 1002, 1003]),
        branch(1004, 'rental', ['rental:9:2'], ['rental'], [1004, 1005, 1006]),
      ),
    ).toBe(true);
    expect(
      capturedReuseCombinationValid(
        branch(1001, 'rental', ['rental:8:1'], ['rental'], [1001, 1002, 1003]),
        branch(1004, 'rental', ['rental:9:2'], ['rental'], [1004, 1005, 1006]),
      ),
    ).toBe(false);
    expect(
      capturedReuseCombinationValid(
        branch(1001, 'planned', ['rental:8:1'], ['rental'], [1001, 1002, 1003]),
        branch(1004, 'rental', ['rental:9:2'], ['rental'], [1004, 1005, 1006]),
      ),
    ).toBe(true);
    expect(
      capturedReuseCombinationValid(
        branch(1001, 'planned', ['own:shared'], ['own'], [1001, 1002, 1003]),
        branch(1004, 'own', ['own:shared'], ['own'], [1004, 1005, 1006]),
      ),
    ).toBe(true);
    expect(
      capturedReuseCombinationValid(
        branch(1001, 'own', ['own:0:1'], ['own'], [1001, 1002, 1003]),
        branch(1004, 'rental', ['rental:9:2'], ['rental'], [1004, 1002, 1006]),
      ),
    ).toBe(true);
    expect(
      capturedReuseCombinationValid(
        branch(1001, 'own', ['own:0:1'], ['own'], [1001, 1002, 1003]),
        branch(1001, 'rental', ['rental:9:2'], ['rental'], [1001, 1004, 1005]),
      ),
    ).toBe(false);
  });
});

describe('lineageSlotExcludedUmaIds', () => {
  const lineage = {
    father: 1001,
    mother: 1002,
    paternalA: 1003,
    paternalB: 1004,
    maternalA: 1005,
    maternalB: 1006,
  };

  test('limits duplicates to direct parent groups', () => {
    expect(lineageSlotExcludedUmaIds(1000, lineage, 'father')).toEqual([
      1000, 1002, 1003, 1004,
    ]);
    expect(lineageSlotExcludedUmaIds(1000, lineage, 'paternalA')).toEqual([
      1001, 1004,
    ]);
    expect(lineageSlotExcludedUmaIds(1000, lineage, 'maternalB')).toEqual([
      1002, 1005,
    ]);
  });

  test('allows target and cross-branch characters in grandparent slots', () => {
    const repeated = {
      ...lineage,
      paternalA: 1000,
      maternalA: 1001,
      maternalB: 1003,
    };
    expect(lineageSlotExcludedUmaIds(1000, repeated, 'paternalA')).toEqual([
      1001, 1004,
    ]);
    expect(lineageSlotExcludedUmaIds(1000, repeated, 'maternalA')).toEqual([
      1002, 1003,
    ]);
  });
});

describe('capturedReusePairPolicy', () => {
  test('uses one canonical direction only when the branches are interchangeable', () => {
    expect(capturedReusePairPolicy('own', true)).toEqual({
      includePaternal: true,
      includeMaternalRentals: true,
      canonicalizeOwnPair: true,
    });
    expect(capturedReusePairPolicy('rental', true).includePaternal).toBe(false);
  });

  test('keeps a borrowed paternal candidate when the branches have fixed roles', () => {
    expect(capturedReusePairPolicy('rental', false)).toEqual({
      includePaternal: true,
      includeMaternalRentals: false,
      canonicalizeOwnPair: false,
    });
  });
});

describe('capturedTraversalCandidates', () => {
  const candidates = [
    { selectionId: 'own:1', source: 'own' as const },
    { selectionId: 'rental:friend', source: 'rental' as const },
    { selectionId: 'rental:extra', source: 'rental' as const },
  ];

  test('keeps only owned records when borrowing is disabled', () => {
    expect(capturedTraversalCandidates(candidates, true)).toEqual([
      candidates[0],
    ]);
  });

  test('keeps friends and extra records when borrowing is enabled', () => {
    expect(capturedTraversalCandidates(candidates, false)).toEqual(candidates);
  });
});

describe('captured slot constraints', () => {
  test('locks the selected training instance for both parent and grandparent positions', () => {
    const lock = { selectionId: 'own:111:42', viewerId: 111, self: {} };
    const member = { trainedCharaId: 42, ownerViewerId: 111 };
    expect(matchesTrainedInstanceLock(member, 'own:0:42', lock)).toBe(true);
    expect(matchesTrainedInstanceLock(member, 'own:111:99', lock)).toBe(false);
    expect(matchesTrainedInstanceLock(member, 'rental:111:42', lock)).toBe(false);
    expect(matchesTrainedInstanceLock(member, undefined, lock)).toBe(true);
    expect(matchesTrainedInstanceLock({ ...member, trainedCharaId: 99 }, undefined, lock)).toBe(false);
    expect(matchesTrainedInstanceLock({ ...member, trainedCharaId: 0 }, undefined, lock)).toBe(false);
  });
  test('allows the target character again in an ancestor slot', () => {
    expect(
      capturedMemberMatchesSlotConstraint(
        { umaId: 1001, cardId: 100101 },
        { targetId: 1001, allowTarget: true },
      ),
    ).toBe(true);
    expect(
      capturedMemberMatchesSlotConstraint(
        { umaId: 1001, cardId: 100101 },
        { targetId: 1001 },
      ),
    ).toBe(false);
  });

  test('a selected position fixes the character type but not the outfit', () => {
    expect(
      capturedMemberMatchesSlotConstraint(
        { umaId: 1001, cardId: 100102 },
        { targetId: 1002, fixedUmaId: 1001, trainedUmaId: 1001 },
      ),
    ).toBe(true);
    expect(
      capturedMemberMatchesSlotConstraint(
        { umaId: 1003, cardId: 100301 },
        { targetId: 1002, fixedUmaId: 1001, trainedUmaId: 1001 },
      ),
    ).toBe(false);
  });

  test('fixed outfit additionally matches the exact card id', () => {
    expect(
      capturedMemberMatchesSlotConstraint(
        { umaId: 1001, cardId: 100102 },
        {
          targetId: 1002,
          fixedUmaId: 1001,
          trainedUmaId: 1001,
          fixedDressCardId: 100101,
        },
      ),
    ).toBe(false);
    expect(
      capturedMemberMatchesSlotConstraint(
        { umaId: 1001, cardId: 100101 },
        {
          targetId: 1002,
          fixedUmaId: 1001,
          trainedUmaId: 1001,
          fixedDressCardId: 100101,
        },
      ),
    ).toBe(true);
  });

  test('filters by the total blue factor stars across all six positions', () => {
    const paternal = capturedBlueFactorTotals([
      {
        blueFactor: {
          id: 103,
          type: 'speed',
          name: '速度',
          stars: 3,
        },
      },
      {
        blueFactor: {
          id: 102,
          type: 'speed',
          name: '速度',
          stars: 2,
        },
      },
      {
        blueFactor: {
          id: 203,
          type: 'stamina',
          name: '耐力',
          stars: 3,
        },
      },
    ]);
    const maternal = capturedBlueFactorTotals([
      {
        blueFactor: {
          id: 101,
          type: 'speed',
          name: '速度',
          stars: 1,
        },
      },
      {
        blueFactor: {
          id: 303,
          type: 'power',
          name: '力量',
          stars: 3,
        },
      },
      { blueFactor: null },
    ]);
    const minimums = {
      speed: 6,
      stamina: 3,
      power: 3,
      guts: 0,
      wisdom: 0,
    };

    expect(
      capturedBlueFactorMinimumsSatisfied(minimums, [paternal, maternal]),
    ).toBe(true);
    expect(
      capturedBlueFactorMinimumsSatisfied({ ...minimums, speed: 7 }, [
        paternal,
        maternal,
      ]),
    ).toBe(false);
    expect(
      capturedBlueFactorMinimumSlotCount({
        speed: 4,
        stamina: 7,
        power: 3,
        guts: 0,
        wisdom: 0,
      }),
    ).toBe(6);
    expect(
      capturedBlueFactorMinimumSlotCount({
        speed: 4,
        stamina: 7,
        power: 3,
        guts: 1,
        wisdom: 0,
      }),
    ).toBe(7);
  });
});

describe('captured candidate matching', () => {
  const candidate = {
    umaId: 1001,
    factor: { type: 'mile', stars: 3 },
    parents: [
      { factor: { type: 'turf', stars: 2 } },
      { factor: { type: 'long', stars: 1 } },
    ],
    lineageFactors: [
      { type: 'turf', stars: 2 },
      { type: 'long', stars: 1 },
      { type: 'dirt', stars: 2 },
      { type: 'dirt', stars: 1 },
      { type: 'turf', stars: 2 },
      { type: 'short', stars: 1 },
    ],
  } as any;

  const position = {
    uma: { id: 1001 },
    factor: { type: 'mile', stars: 2 },
    minimumDemand: { turf: 2 },
    cumulativeDemand: { turf: 2, dirt: 3 },
  } as any;

  test('matches the character, self factor type, and direct parents', () => {
    expect(capturedUmaMatchesGeneratedCandidate(candidate, position)).toBe(
      true,
    );
    expect(
      capturedUmaMatchesGeneratedCandidate(
        { ...candidate, umaId: 1002 },
        position,
      ),
    ).toBe(false);
    expect(
      capturedUmaMatchesGeneratedCandidate(
        { ...candidate, factor: { type: 'mile', stars: 1 } },
        position,
      ),
    ).toBe(true);
    expect(
      capturedUmaMatchesGeneratedCandidate(
        { ...candidate, factor: { type: 'short', stars: 3 } },
        position,
      ),
    ).toBe(false);
  });

  test('requires minimum demand from direct parents', () => {
    expect(
      capturedUmaMatchesGeneratedCandidate(
        {
          ...candidate,
          parents: [
            { factor: { type: 'long', stars: 2 } },
            { factor: { type: 'short', stars: 1 } },
          ],
        },
        position,
      ),
    ).toBe(false);
  });

  test('ignores cumulative demand from the full six-factor lineage', () => {
    expect(
      capturedUmaMatchesGeneratedCandidate(
        {
          ...candidate,
          lineageFactors: candidate.lineageFactors.filter(
            (factor: any) => factor.type !== 'dirt',
          ),
        },
        position,
      ),
    ).toBe(true);
  });

  test('does not constrain the self red factor for a free slot', () => {
    expect(
      capturedUmaMatchesGeneratedCandidate(
        { ...candidate, factor: { type: 'short', stars: 1 } },
        { ...position, factor: { ...position.factor, free: true } },
      ),
    ).toBe(true);
  });
});

describe('captured factor probability', () => {
  const factorMeta = {
    1001203: {
      id: 1001203,
      groupId: 10012,
      stars: 3 as const,
      factorType: 5 as const,
      name: '宝冢纪念',
      skillGroupIds: [20018],
    },
    2001803: {
      id: 2001803,
      groupId: 20018,
      stars: 3 as const,
      factorType: 4 as const,
      name: '夏季优俊少女○',
      skillGroupIds: [20018],
    },
    10010102: {
      id: 10010102,
      groupId: 100101,
      stars: 2 as const,
      factorType: 3 as const,
      name: '璀璨流星',
      skillGroupIds: [90001],
    },
  };

  test('uses the configured 1/2/3-star base probabilities', () => {
    expect(capturedFactorBaseProbability(5, 3)).toBeCloseTo(0.03);
    expect(capturedFactorBaseProbability(4, 3)).toBeCloseTo(0.09);
    expect(capturedFactorBaseProbability(3, 3)).toBeCloseTo(0.15);
    expect(probabilityAtLeastOnce(0.03)).toBeCloseTo(0.0591);
  });

  test('applies compatibility to green, skill, and race factors', () => {
    expect(capturedFactorInheritanceProbability(3, 3, 50)).toBeCloseTo(0.225);
    expect(capturedFactorInheritanceProbability(4, 3, 50)).toBeCloseTo(0.135);
    expect(capturedFactorInheritanceProbability(5, 3, 50)).toBeCloseTo(0.045);
  });

  test('combines race and skill factors as alternative skill sources', () => {
    const probability = capturedFactorTargetProbability(
      [
        {
          factor: { id: 1001203, groupId: 10012, stars: 3 },
          generation: 2,
          compatibility: 50,
        },
        {
          factor: { id: 2001803, groupId: 20018, stars: 3 },
          generation: 1,
          compatibility: 20,
        },
      ],
      { kind: 'skill', groupId: 20018 },
      factorMeta,
    );
    const raceProbability = probabilityAtLeastOnce(0.03 * 1.5);
    const skillProbability = probabilityAtLeastOnce(0.09 * 1.2);
    expect(probability).toBeCloseTo(
      1 - (1 - raceProbability) * (1 - skillProbability),
    );
  });

  test('counts factor sources matching the configured skills', () => {
    expect(
      capturedSelectedSkillFactorCount(
        [
          { id: 1001203, groupId: 10012, stars: 3 },
          { id: 2001803, groupId: 20018, stars: 3 },
          { id: 10010102, groupId: 100101, stars: 2 },
        ],
        [{ kind: 'skill', groupId: 20018 }],
        factorMeta,
      ),
    ).toBe(2);
  });

  test('treats a green factor as a skill source: direct parent guaranteed, ancestor rolled twice', () => {
    const factor = { id: 10010102, groupId: 100101, stars: 2 as const };
    expect(
      capturedFactorTargetProbability(
        [{ factor, generation: 1, compatibility: 50 }],
        { kind: 'skill', groupId: 90001 },
        factorMeta,
      ),
    ).toBe(1);
    expect(
      capturedFactorTargetProbability(
        [{ factor, generation: 2, compatibility: 50 }],
        { kind: 'skill', groupId: 90001 },
        factorMeta,
      ),
    ).toBeCloseTo(probabilityAtLeastOnce(0.15));
  });
});

describe('captured factor display order', () => {
  test('places the unique factor immediately after blue and aptitude factors', () => {
    expect(
      capturedDetailFactorOrder(
        [
          { id: 302, groupId: 3, stars: 2 },
          { id: 3202, groupId: 32, stars: 2 },
          { id: 2004502, groupId: 20045, stars: 2 },
          { id: 1000302, groupId: 10003, stars: 2 },
          { id: 10320202, groupId: 103202, stars: 2 },
        ],
        302,
        3202,
      ).map((factor) => factor.id),
    ).toEqual([10320202, 2004502, 1000302]);
  });

  test('keeps scenario factors with their catalogue names', () => {
    expect(
      capturedScenarioFactors(
        [
          { id: 3000503, groupId: 30005, stars: 3 },
          { id: 2001803, groupId: 20018, stars: 3 },
        ],
        {
          3000503: {
            id: 3000503,
            groupId: 30005,
            stars: 3,
            factorType: 6,
            name: '荣耀女神杯剧本',
            skillGroupIds: [],
          },
        },
      ),
    ).toEqual([{ id: 3000503, name: '荣耀女神杯剧本', stars: 3 }]);
  });
});

describe('normalizeSuccessionIndex', () => {
  test('counts all owned instances of the planned character across outfits and sources', async () => {
    const storageKey = 'uma-tools:succession-planner:v1';
    const previous = localStorage.getItem(storageKey);
    const previousElectron = window.electron;
    (window as any).electron = {
      utils: {
        getUmaDatabase: async () => ({ cards: {}, charas: {}, skills: {} }),
      },
      ipcRenderer: { on: () => () => {}, sendMessage: () => {} },
      packetListener: {
        getSuccessionIndex: async () => ({
          viewerId: 111,
          data: {
            trained_chara: [
              {
                ...trainedUma(1, 100101, 3202, [
                  {
                    position_id: 10,
                    card_id: 100201,
                    factor_info_array: [
                      { factor_id: 1202 },
                      { factor_id: 303 },
                    ],
                  },
                  {
                    position_id: 20,
                    card_id: 100301,
                    factor_info_array: [{ factor_id: 1202 }],
                  },
                ]),
                viewer_id: 111,
                factor_info_array: [
                  { factor_id: 3202 },
                  { factor_id: 202 },
                  { factor_id: 2004502 },
                ],
              },
            ],
          },
        }),
      },
    };
    const parent = (
      instance_id: number,
      card_id: number,
      factorId: number,
    ) => ({
      source: 'own',
      instance_id,
      card_id,
      factors: [{ id: factorId }],
      // The target is allowed to appear as a grandparent.
      ancestors: [100201, 100301].map((id) => ({
        card_id: id,
        factors: [{ id: 1202 }],
      })),
    });
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        targetId: 1002,
        lineage: {
          father: 1001,
          paternalA: 1004,
          paternalB: 1005,
          mother: 1006,
        },
        fixedDressSlots: { paternalA: 100401 },
        slotRouteOverrides: { paternalB: { routeId: 'none', minimums: {} } },
        excludedCapturedSelectionIds: ['own:0:3'],
        pendingCapturedParents: { paternal: { umaId: 1001 } },
      }),
    );
    try {
      const page = render(
        React.createElement(SuccessionPlannerPage as React.FC<any>, {
          embedded: true,
          dashboardParents: [
            parent(1, 100101, 3202),
            parent(2, 100401, 3402),
            parent(3, 100102, 3402),
          ],
        }),
      );
      await act(async () => {});
      expect(JSON.parse(localStorage.getItem(storageKey)!)).not.toHaveProperty(
        'pendingCapturedParents',
      );
      fireEvent.click(
        page.getByRole('button', { name: '为父亲 A使用已有马娘填充' }),
      );
      const picker = within(
        page.getByRole('dialog', { name: '选择父亲 A已有马娘' }),
      );
      fireEvent.click(picker.getByRole('button', { name: '自己的 (2)' }));
      expect(picker.getAllByRole('button', { name: '查看详细' })).toHaveLength(
        2,
      );
      expect(picker.getByText(/^契合度 \d+$/)).toBeTruthy();
      expect(picker.getByText('已加入黑名单')).toBeTruthy();
      expect(picker.queryByText(/共同 G1|当前位置/)).toBeNull();
      fireEvent.click(picker.getByRole('button', { name: '筛选' }));
      fireEvent.click(picker.getByLabelText('仅看可填充'));
      expect(picker.getByRole('button', { name: '自己的 (1)' })).toBeTruthy();
      fireEvent.click(picker.getByRole('button', { name: '长距离' }));
      expect(picker.getByRole('button', { name: '自己的 (0)' })).toBeTruthy();
      fireEvent.click(picker.getByRole('button', { name: '清空筛选' }));
      expect(picker.getByRole('button', { name: '自己的 (2)' })).toBeTruthy();
      const priorPlan = JSON.parse(localStorage.getItem(storageKey)!);
      const card = picker.getByText(/^契合度 \d+$/).closest('article')!;
      fireEvent.click(card);
      expect(
        page.container.querySelector(
          '[data-lineage-slot="father"] .plannerFactorList',
        )?.textContent,
      ).toMatch(/耐力.*白因子/);
      expect(
        page.container.querySelector(
          '[data-lineage-slot="paternalA"] .plannerFactorList',
        )?.textContent,
      ).toContain('力量');
      page.unmount();
      const reopened = render(
        React.createElement(SuccessionPlannerPage as React.FC<any>, {
          embedded: true,
        }),
      );
      await act(async () => {});
      fireEvent.click(reopened.getByRole('button', { name: '清除父亲 A' }));
      const restored = JSON.parse(localStorage.getItem(storageKey)!);
      expect(restored.lineage).toEqual(priorPlan.lineage);
      expect(restored.slotRouteOverrides).toEqual(priorPlan.slotRouteOverrides);
      expect(restored.fixedDressSlots).toEqual(priorPlan.fixedDressSlots);
      expect(restored.trainedUmaSettings).toEqual(priorPlan.trainedUmaSettings);
      expect(
        reopened.getByRole('button', { name: '为父亲 A使用已有马娘填充' }),
      ).toBeTruthy();
    } finally {
      (window as any).electron = previousElectron;
      if (previous === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, previous);
    }
  });

  test('does not treat a different viewer in the owned array as the current player', () => {
    const parents = [
      {
        position_id: 10,
        card_id: 100201,
        factor_info_array: [{ factor_id: 302 }, { factor_id: 1202 }],
      },
      {
        position_id: 20,
        card_id: 100301,
        factor_info_array: [{ factor_id: 202 }, { factor_id: 2102 }],
      },
    ];
    const normalized = normalizeSuccessionIndex({
      receivedAt: '2026-08-19T00:00:00.000Z',
      viewerId: 111,
      data: {
        trained_chara: [
          {
            ...trainedUma(1, 100101, 3202, parents),
            viewer_id: 111,
            factor_info_array: [{ factor_id: 302 }, { factor_id: 3202 }],
          },
          {
            ...trainedUma(2, 100401, 1202, parents),
            viewer_id: 222,
            factor_info_array: [{ factor_id: 202 }, { factor_id: 1202 }],
          },
          {
            ...trainedUma(3, 100401, 1202, parents),
            viewer_id: 333,
            factor_info_array: [{ factor_id: 202 }, { factor_id: 1202 }],
          },
        ],
        succession_trained_chara_data: {
          summary_user_info_array: [
            { viewer_id: 222, name: '关注玩家', friend_state: 1 },
            { viewer_id: 333, name: '系统推荐', friend_state: 0 },
          ],
        },
      },
    });

    expect(
      normalized.map(({ viewerId, source }) => ({ viewerId, source })),
    ).toEqual([
      { viewerId: 111, source: 'own' },
      { viewerId: 222, source: 'rental' },
    ]);
    expect(normalized[1].ownerName).toBe('关注玩家');
  });

  test('applies factor research upgrades to each lineage position', () => {
    const normalized = normalizeSuccessionIndex({
      receivedAt: '2026-08-19T00:00:00.000Z',
      data: {
        trained_chara: [
          {
            trained_chara_id: 675758571247,
            card_id: 100101,
            factor_info_array: [
              { factor_id: 302 },
              { factor_id: 3202 },
              { factor_id: 2003302 },
            ],
            factor_extend_array: [
              { position_id: 1, base_factor_id: 2003302, factor_id: 2003303 },
              { position_id: 10, base_factor_id: 302, factor_id: 303 },
              {
                position_id: 10,
                base_factor_id: 10040202,
                factor_id: 10040203,
              },
              { position_id: 20, base_factor_id: 202, factor_id: 203 },
              {
                position_id: 20,
                base_factor_id: 2004502,
                factor_id: 2004503,
              },
            ],
            succession_chara_array: [
              {
                position_id: 10,
                card_id: 100201,
                factor_info_array: [
                  { factor_id: 302 },
                  { factor_id: 1202 },
                  { factor_id: 10040202 },
                ],
              },
              {
                position_id: 20,
                card_id: 100301,
                factor_info_array: [
                  { factor_id: 202 },
                  { factor_id: 2102 },
                  { factor_id: 2004502 },
                ],
              },
            ],
          },
        ],
      },
    });

    expect(normalized).toHaveLength(1);
    expect(normalized[0].blueFactor?.stars).toBe(2);
    expect(
      normalized[0].parents.map((parent) => parent.blueFactor?.stars),
    ).toEqual([3, 3]);
    expect(normalized[0].inheritanceFactors).toEqual(
      expect.arrayContaining([{ id: 2003303, groupId: 20033, stars: 3 }]),
    );
    expect(normalized[0].parents[0].inheritanceFactors).toEqual(
      expect.arrayContaining([
        { id: 303, groupId: 3, stars: 3 },
        { id: 10040203, groupId: 100402, stars: 3 },
      ]),
    );
    expect(normalized[0].parents[1].inheritanceFactors).toEqual(
      expect.arrayContaining([
        { id: 203, groupId: 2, stars: 3 },
        { id: 2004503, groupId: 20045, stars: 3 },
      ]),
    );
  });

  test('merges persisted scanned players into rental candidates', () => {
    const practicePartner = {
      viewer_id: 245749415802,
      trained_chara_id: 99,
      card_id: 100101,
      rank_score: 20000,
      factor_info_array: [{ factor_id: 3203 }],
      succession_chara_array: [
        {
          position_id: 10,
          card_id: 100201,
          factor_info_array: [{ factor_id: 1202 }],
        },
        {
          position_id: 20,
          card_id: 100401,
          factor_info_array: [{ factor_id: 2202 }],
        },
      ],
    };
    const merged = mergeScannedSuccessionPlayers(null, [
      {
        viewerId: '245749415802',
        name: '测试玩家',
        fetchedAt: '2026-08-18T12:00:00.000Z',
        userInfo: { viewer_id: 245749415802, name: '测试玩家' },
        practicePartner,
      },
    ]);
    const normalized = normalizeSuccessionIndex(merged);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toMatchObject({
      source: 'rental',
      viewerId: 245749415802,
      ownerName: '测试玩家',
      trainedCharaId: 99,
    });
  });

  test('builds own and rental three-generation records from load/index', () => {
    const ownParents = [
      {
        position_id: 10,
        card_id: 100201,
        factor_info_array: [{ factor_id: 1102 }],
        win_saddle_id_array: [1, 2, 2, 0],
      },
      {
        position_id: 20,
        card_id: 100301,
        factor_info_array: [{ factor_id: 2101 }],
        win_saddle_id_array: [2, 3],
      },
      {
        position_id: 11,
        factor_info_array: [{ factor_id: 3201 }],
      },
      {
        position_id: 12,
        factor_info_array: [{ factor_id: 3202 }],
      },
      {
        position_id: 21,
        factor_info_array: [{ factor_id: 3101 }],
      },
      {
        position_id: 22,
        factor_info_array: [{ factor_id: 3402 }],
      },
    ];
    const rentalParents = [
      {
        position_id: 10,
        card_id: 100501,
        factor_info_array: [{ factor_id: 3103 }],
      },
      {
        position_id: 20,
        card_id: 100601,
        factor_info_array: [{ factor_id: 3402 }],
      },
    ];
    const result = normalizeSuccessionIndex({
      receivedAt: '2026-08-18T00:00:00.000Z',
      data: {
        trained_chara: [
          {
            ...trainedUma(1, 100101, 3203, ownParents, [1, 3, 3]),
            chara_id: 100102,
            factor_info_array: [
              { factor_id: 402 },
              { factor_id: 3203 },
              { factor_id: 1003402 },
              { factor_id: 10190101 },
            ],
          },
        ],
        succession_trained_chara_data: {
          summary_user_info_array: [
            { viewer_id: 9, name: '好友', friend_state: 3 },
          ],
          succession_trained_chara_array: [
            {
              ...trainedUma(2, 100401, 1203, rentalParents),
              viewer_id: 9,
              factor_info_array: [
                { factor_id: 503 },
                { factor_id: 1203 },
                { factor_id: 1000302 },
                { factor_id: 1000401 },
                { factor_id: 10040102 },
              ],
            },
          ],
        },
      },
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      source: 'own',
      trainedCharaId: 1,
      cardId: 100101,
      umaId: 1001,
      factor: { type: 'mile', stars: 3 },
      blueFactor: { name: '毅力', stars: 2 },
      uniqueFactorStars: 1,
      whiteFactorCount: 1,
      inheritanceFactors: expect.arrayContaining([
        { id: 1003402, groupId: 10034, stars: 2 },
        { id: 10190101, groupId: 101901, stars: 1 },
      ]),
      winSaddleIds: [1, 3],
      parents: [
        {
          umaId: 1002,
          factor: { type: 'turf', stars: 2 },
          winSaddleIds: [1, 2],
        },
        {
          umaId: 1003,
          factor: { type: 'nige', stars: 1 },
          winSaddleIds: [2, 3],
        },
      ],
      lineageFactors: expect.arrayContaining([
        expect.objectContaining({ type: 'turf', stars: 2 }),
        expect.objectContaining({ type: 'nige', stars: 1 }),
        expect.objectContaining({ type: 'mile', stars: 1 }),
        expect.objectContaining({ type: 'mile', stars: 2 }),
        expect.objectContaining({ type: 'short', stars: 1 }),
        expect.objectContaining({ type: 'long', stars: 2 }),
      ]),
    });
    expect(result[0].lineageFactors).toHaveLength(6);
    expect(result[1]).toMatchObject({
      source: 'rental',
      viewerId: 9,
      ownerName: '好友',
      factor: { type: 'dirt', stars: 3 },
      blueFactor: { name: '智力', stars: 3 },
      uniqueFactorStars: 2,
      whiteFactorCount: 2,
    });
  });

  test('matches saddle groups and counts G1 entries from the first horse like the backend', () => {
    expect(detailedCommonG1Count([18], [155], [18])).toBe(1);
    expect(detailedCommonG1Count([185, 186], [185], [185, 186])).toBe(2);
    expect(detailedCommonG1Count([185], [185, 186], [185, 186])).toBe(1);
    expect(detailedCommonG1Count([18, 155], [18], [18])).toBe(1);
  });

  test('falls back when either detailed saddle list is missing', () => {
    expect(detailedCommonG1Count([], [2, 3], [1, 2, 3])).toBeUndefined();
    expect(detailedCommonG1Count([1, 2], [2, 3], [])).toBeUndefined();
  });

  test('matches any costume when candidate position has no fixed cardId and restricts costume when cardId is set', () => {
    const [candidate] = normalizeSuccessionIndex({
      receivedAt: '2026-01-01T00:00:00.000Z',
      viewerId: 1,
      data: {
        trained_chara: [
          trainedUma(10, 100102, 3203, [
            { position_id: 10, card_id: 100201, factor_info_array: [{ factor_id: 3203 }] },
            { position_id: 20, card_id: 100301, factor_info_array: [{ factor_id: 3202 }] },
          ]),
        ],
      },
    });
    expect(candidate).toBeDefined();
    expect(candidate.cardId).toBe(100102);

    const basePosition = {
      uma: { id: 1001, name: '特别周', aptitudes: {} as any, relationTypes: [] },
      factor: { type: 'mile' as const, stars: 3 as const },
      minimumDemand: { mile: 4 },
    };

    // No costume specified -> alt costume 100102 matches freely
    expect(capturedUmaMatchesGeneratedCandidate(candidate, basePosition)).toBe(true);
    // Costume fixed to 100101 -> alt costume 100102 does NOT match
    expect(
      capturedUmaMatchesGeneratedCandidate(candidate, {
        ...basePosition,
        cardId: 100101,
      }),
    ).toBe(false);
    // Costume fixed to 100102 -> matches
    expect(
      capturedUmaMatchesGeneratedCandidate(candidate, {
        ...basePosition,
        cardId: 100102,
      }),
    ).toBe(true);
  });
});

describe('computeDesignMinimumRequirements and extra factor filters', () => {
  test('computes minimum self stars (1★ instead of forced 3★) for parent and grandparents', () => {
    const reqs = computeDesignMinimumRequirements({
      targetDemand: { short: 7 },
      paternal: {
        parent: { code: 'A', factor: { type: 'short', stars: 3 } },
        grandparents: [
          { code: 'AA', factor: { type: 'short', stars: 3 } },
          { code: 'AB', factor: { type: 'short', stars: 3 } },
        ],
        greatPositions: [],
        parentCareerDemand: {},
      },
      maternal: {
        parent: {
          code: 'B',
          factor: { type: 'short', stars: 3, free: true },
        },
        grandparents: [
          { code: 'BA', factor: { type: 'turf', stars: 3, free: true, unconstrained: true } },
          { code: 'BB', factor: { type: 'turf', stars: 3, free: true, unconstrained: true } },
        ],
        greatPositions: [],
        parentCareerDemand: {},
      },
    });

    // Parent A needs 7★ across A + AA + AB: self ≥1★, parents ≥4★, combined ≥7★
    expect(reqs.A).toEqual({
      self: { type: 'short', minStars: 1 },
      parents: { short: 4 },
      combined: { short: 7 },
    });
    // Grandparent AA only needs 1★ self (A=3 + AB=3 + AA=1 = 7) and no parent demand
    expect(reqs.AA).toEqual({
      self: { type: 'short', minStars: 1 },
      parents: {},
      combined: { short: 1 },
    });
    // Free maternal branch has no mandatory red factor requirement
    expect(reqs.B).toEqual({ parents: {}, combined: {} });
    expect(reqs.BA).toEqual({ parents: {}, combined: {} });
  });

  test('derives exact grandparent self + parents demand when fixing parent career aptitude with a trained sibling', () => {
    // Parent B needs dirt ≥10★. Trained sibling BA has short 3★ self, dirt 2★ + middle 3★ parents.
    // Remaining dirt for BB + BBA + BBB = 8★ -> BB self ≥2★, BB parents ≥5★, BB combined ≥8★.
    const reqs = computeDesignMinimumRequirements({
      targetDemand: { short: 1 },
      paternal: {
        parent: { code: 'A', factor: { type: 'turf', stars: 3, free: true, unconstrained: true } },
        grandparents: [
          { code: 'AA', factor: { type: 'turf', stars: 3, free: true, unconstrained: true } },
          { code: 'AB', factor: { type: 'turf', stars: 3, free: true, unconstrained: true } },
        ],
        greatPositions: [],
        parentCareerDemand: {},
      },
      maternal: {
        parent: { code: 'B', factor: { type: 'turf', stars: 3, free: true, unconstrained: true } },
        grandparents: [
          { code: 'BA', factor: { type: 'short', stars: 3 } },
          { code: 'BB', factor: { type: 'dirt', stars: 3 } },
        ],
        greatPositions: [
          { factor: { type: 'dirt', stars: 2 } },
          { factor: { type: 'middle', stars: 3 } },
          { factor: { type: 'dirt', stars: 3 } },
          { factor: { type: 'dirt', stars: 3 } },
        ],
        parentCareerDemand: { dirt: 10 },
        trainedGrandparentParents: [
          [
            { type: 'dirt', stars: 2 },
            { type: 'middle', stars: 3 },
          ],
          undefined,
        ],
      },
    });

    expect(reqs.BB).toEqual({
      self: { type: 'dirt', minStars: 2 },
      parents: { dirt: 5 },
      combined: { dirt: 8 },
    });

    const parts = positionMinimumRequirementParts(reqs.BB);
    expect(parts).toEqual([
      { label: '本体', text: '泥地 ≥2★' },
      { label: '父辈', text: '泥地 ≥5★' },
      { label: '本体+父辈', text: '泥地 ≥8★' },
    ]);

    const bbPos = {
      uma: { id: 1026 },
      factor: { type: 'dirt' as const, stars: 3 as const },
      minimumRequirement: reqs.BB,
    } as any;

    // 2★ self + 3★ + 3★ parents = 8★ -> PASSES (no forced 3★!)
    expect(
      capturedUmaMatchesGeneratedCandidate(
        {
          umaId: 1026,
          cardId: 102601,
          factor: { type: 'dirt', stars: 2 },
          parents: [
            { factor: { type: 'dirt', stars: 3 } },
            { factor: { type: 'dirt', stars: 3 } },
          ],
        } as any,
        bbPos,
      ),
    ).toBe(true);

    // 1★ self + 3★ + 3★ parents = 7★ < 8★ -> REJECTED
    expect(
      capturedUmaMatchesGeneratedCandidate(
        {
          umaId: 1026,
          cardId: 102601,
          factor: { type: 'dirt', stars: 1 },
          parents: [
            { factor: { type: 'dirt', stars: 3 } },
            { factor: { type: 'dirt', stars: 3 } },
          ],
        } as any,
        bbPos,
      ),
    ).toBe(false);

    // 2★ self + 3★ + 2★ parents = 7★ < 8★ -> REJECTED
    expect(
      capturedUmaMatchesGeneratedCandidate(
        {
          umaId: 1026,
          cardId: 102601,
          factor: { type: 'dirt', stars: 2 },
          parents: [
            { factor: { type: 'dirt', stars: 3 } },
            { factor: { type: 'dirt', stars: 2 } },
          ],
        } as any,
        bbPos,
      ),
    ).toBe(false);
  });

  test('candidateMatchesExtraFactorFilters filters optional red and blue stars accurately', () => {
    const candidate = {
      factor: { type: 'short', stars: 2 },
      blueFactor: { type: 'speed', stars: 3 },
      parents: [
        {
          factor: { type: 'dirt', stars: 3 },
          blueFactor: { type: 'speed', stars: 3 },
        },
        {
          factor: { type: 'dirt', stars: 2 },
          blueFactor: { type: 'stamina', stars: 2 },
        },
      ],
    } as any;

    expect(
      candidateMatchesExtraFactorFilters(
        candidate,
        [{ type: 'short', minSelfStars: 2 }, { type: 'dirt', minTotalStars: 5 }],
        [{ type: 'speed', minTotalStars: 6 }],
      ),
    ).toBe(true);
    expect(
      candidateMatchesExtraFactorFilters(
        candidate,
        [{ type: 'short', minSelfStars: 3 }],
        [],
      ),
    ).toBe(false);
    expect(
      candidateMatchesExtraFactorFilters(
        candidate,
        [],
        [{ type: 'speed', minTotalStars: 7 }],
      ),
    ).toBe(false);
  });

  test('summarizeAlternativeFactorDemand highlights heavy vs zero aptitude raise slots for More Choices', () => {
    const route = {
      id: 'short-mile-middle-dirt',
      name: '短英中泥',
      shortName: '短英中泥',
      g1Count: 20,
      winSaddleIds: [],
      aptitudes: ['turf', 'short', 'mile', 'middle', 'dirt'] as const,
    } as any;
    const minimums = {
      turf: 5,
      dirt: 5,
      short: 5,
      mile: 5,
      middle: 5,
      long: 5,
      nige: 5,
      senko: 5,
      sashi: 5,
      oikomi: 5,
    };

    const hardUma = {
      id: 1039,
      name: '川上公主',
      aptitudes: {
        turf: 7,
        dirt: 1, // G -> C needs 10★ (4 slots)
        short: 3, // E -> C needs 4★ (2 slots)
        mile: 7,
        middle: 7,
        long: 1,
        nige: 1,
        senko: 6,
        sashi: 7,
        oikomi: 2,
      },
      relationTypes: [],
    };
    const hardSummary = summarizeAlternativeFactorDemand(
      hardUma,
      route,
      minimums,
      'middle',
      7,
    );
    expect(hardSummary.demand).toEqual({ dirt: 10, short: 4 });
    expect(hardSummary.slots).toBe(6);
    expect(
      hardSummary.aptitudeRequirements.find((item) => item.type === 'dirt'),
    ).toEqual({ type: 'dirt', baseRank: 1, targetRank: 5, requiredStars: 10 });

    const easyUma = {
      id: 1006,
      name: '小栗帽',
      aptitudes: {
        turf: 7,
        dirt: 6,
        short: 5,
        mile: 7,
        middle: 7,
        long: 6,
        nige: 1,
        senko: 7,
        sashi: 7,
        oikomi: 3,
      },
      relationTypes: [],
    };
    const easySummary = summarizeAlternativeFactorDemand(
      easyUma,
      route,
      minimums,
      'middle',
      7,
    );
    expect(easySummary.demand).toEqual({});
    expect(easySummary.slots).toBe(0);
  });

  test('parentFactorFiltersToExtraSearchFilters maps breeding-library filters to red and blue search filters', () => {
    const converted = parentFactorFiltersToExtraSearchFilters([
      { groupId: 1, scope: 'lineage', minimumStars: 6 },
      { groupId: 2, scope: 'self', minimumStars: 3 },
      { groupId: 12, scope: 'lineage', minimumStars: 0 },
      { groupId: 33, scope: 'self', minimumStars: 2 },
    ]);
    expect(converted).toEqual({
      extraRedFilters: [
        { type: 'dirt', minTotalStars: 1 },
        { type: 'middle', minSelfStars: 2 },
      ],
      extraBlueFilters: [
        { type: 'speed', minTotalStars: 6 },
        { type: 'stamina', minSelfStars: 3 },
      ],
    });
  });

  test('visibleCompleteDesignBranches keeps both paternal and maternal branches visible even when fully fixed', () => {
    const pos = (code: string, generation: 1 | 2, fixed: boolean) => ({
      code,
      generation,
      factor: { type: 'middle' as const, stars: 3 as const },
      fixed,
      requiresUma: true,
    });
    expect(
      visibleCompleteDesignBranches({
        positions: [
          pos('A', 1, true),
          pos('AA', 2, true),
          pos('AB', 2, true),
          pos('B', 1, true),
          pos('BA', 2, false),
          pos('BB', 2, false),
        ],
        cumulativeRequirements: [],
        issues: [],
      }),
    ).toEqual(['paternal', 'maternal']);
    expect(
      visibleCompleteDesignBranches({
        positions: [
          pos('A', 1, true),
          pos('AA', 2, true),
          pos('AB', 2, true),
          pos('B', 1, true),
          pos('BA', 2, true),
          pos('BB', 2, true),
        ],
        cumulativeRequirements: [],
        issues: [],
      }),
    ).toEqual(['paternal', 'maternal']);
  });

  test('computeDesignMinimumRequirements marks probability-raise self factors when S-rank target is active', () => {
    const reqs = computeDesignMinimumRequirements({
      targetDemand: { short: 1 },
      probabilityRaiseTypes: ['short'],
      paternal: {
        parent: { code: 'A', factor: { type: 'short', stars: 3 } },
        grandparents: [
          { code: 'AA', factor: { type: 'short', stars: 3 } },
          { code: 'AB', factor: { type: 'dirt', stars: 3 } },
        ],
        greatPositions: [
          { factor: { type: 'middle', stars: 3 } },
          { factor: { type: 'dirt', stars: 3 } },
          { factor: { type: 'middle', stars: 3 } },
          { factor: { type: 'dirt', stars: 3 } },
        ],
        parentCareerDemand: { middle: 4, dirt: 7 },
      },
      maternal: {
        parent: { code: 'B', factor: { type: 'short', stars: 3 } },
        grandparents: [
          { code: 'BA', factor: { type: 'middle', stars: 3 } },
          { code: 'BB', factor: { type: 'middle', stars: 3 } },
        ],
        greatPositions: [
          { factor: { type: 'long', stars: 3 } },
          { factor: { type: 'long', stars: 3 } },
          { factor: { type: 'long', stars: 3 } },
          { factor: { type: 'long', stars: 3 } },
        ],
        parentCareerDemand: { middle: 4, long: 10 },
      },
    });
    expect(reqs.A?.self).toEqual({ type: 'short', minStars: 1 });
    expect(reqs.AA?.self).toEqual({ type: 'short', minStars: 1 });
    expect(reqs.AB?.self).toEqual({ type: 'dirt', minStars: 1 });
    expect(reqs.B?.self).toEqual({ type: 'short', minStars: 1 });
  });

  test('finds maximum-probability route for 采珠 短S when pinned short-A grandparents must supply parent route demands', async () => {
    jest.useFakeTimers();
    const prevElectron = (window as any).electron;
    (window as any).electron = {
      utils: {
        getUmaDatabase: () =>
          Promise.resolve({ cards: {}, charas: {}, skills: {} }),
      },
      ipcRenderer: {
        on: () => () => {},
        sendMessage: () => {},
      },
    };
    try {
      window.localStorage.setItem(
        'uma-tools:succession-planner:v1',
        JSON.stringify({
          targetId: 1042, // 采珠
          lineage: {
            father: 1051, // 西野花
            paternalA: 1053, // 青竹回忆
            paternalB: 1010, // 大树快车
            mother: 1010, // 大树快车
            maternalA: 0,
            maternalB: 0,
          },
          routes: {
            paternal: 'short-mile-middle-dirt',
            maternal: 'mile-middle-dirt',
          },
          inheritanceAptitudes: ['short'],
          inheritanceAptitudeDefaultsMigrated: true,
          routeMinimumDefaultsMigrated: true,
        }),
      );
      const { getByRole, queryByText, container } = render(
        React.createElement(SuccessionPlannerPage as React.FC<any>, {
          embedded: true,
        }),
      );
      await act(async () => {
        await Promise.resolve();
      });
      // Open settings and raise 短距离 probability target to S
      fireEvent.click(getByRole('button', { name: '设置' }));
      fireEvent.click(
        getByRole('button', { name: '修改短距离概率目标等级' }),
      );
      const rankButtons = Array.from(
        document.body.querySelectorAll<HTMLButtonElement>(
          '.successionInheritanceRankChoices button',
        ),
      );
      expect(rankButtons.length).toBeGreaterThanOrEqual(2);
      fireEvent.click(rankButtons[rankButtons.length - 1]!);
      const closeBtn = document.body.querySelector<HTMLButtonElement>(
        'button[aria-label="关闭设置"]',
      );
      if (closeBtn) fireEvent.click(closeBtn);

      fireEvent.click(
        getByRole('button', { name: /计算最优种马路线/ }),
      );
      for (let step = 0; step < 5; step += 1) {
        act(() => {
          jest.runAllTimers();
        });
      }

      expect(queryByText('未找到可行的种马路线')).toBeNull();
      expect(container.textContent).toContain('候选 1');
      expect(container.textContent).toContain('父系');
      expect(container.textContent).toContain('母系');
      // Paternal A/AA/AB and maternal B are all visible and locked while still showing factor requirements
      const firstResult = container.querySelector('.successionOptimalResult');
      const cardByCode = new Map(
        Array.from(firstResult?.querySelectorAll('article') || []).map(
          (card) => [
            card.querySelector('header b')?.textContent?.trim() || '',
            card.textContent?.replace(/\s+/g, ' ').trim() || '',
          ],
        ),
      );
      expect(cardByCode.get('A')).toContain('西野花');
      expect(cardByCode.get('A')).toContain('短距离');
      expect(cardByCode.get('AA')).toContain('青竹回忆');
      expect(cardByCode.get('AA')).toContain('短距离');
      expect(cardByCode.get('AB')).toContain('大树快车');
      expect(cardByCode.get('B')).toContain('大树快车');
      expect(cardByCode.get('B')).toContain('短距离');
      const probMatch = firstResult?.textContent?.match(/达成概率\s*(\d+\.\d+)%/);
      expect(probMatch).toBeTruthy();
      expect(Number(probMatch?.[1] || 0)).toBeGreaterThan(50);

      // Open 更多选择 on unlocked BA slot and verify replacement preview shows 达成率 and upstream demands
      const moreBtn = firstResult?.querySelector<HTMLButtonElement>(
        'button[aria-label="查看BA位更多选择"]',
      );
      expect(moreBtn).toBeTruthy();
      if (moreBtn) {
        fireEvent.click(moreBtn);
        const modal = document.body.querySelector(
          '[aria-label="BA 位更多选择"]',
        );
        expect(modal?.textContent).toContain('达成率');
        expect(modal?.textContent).not.toContain('自由 0/6 槽');
      }
    } finally {
      window.localStorage.removeItem('uma-tools:succession-planner:v1');
      (window as any).electron = prevElectron;
      jest.useRealTimers();
    }
  });

  test('capturedUmaMatchesGeneratedCandidate enforces locked grandparent characters on parent slots', () => {
    expect(parentUmaIdsMatchRequired([1053, 1010], [1010, 1053])).toBe(true);
    expect(parentUmaIdsMatchRequired([1053, 1010], [1053])).toBe(true);
    expect(parentUmaIdsMatchRequired([1053, 1006], [1053, 1010])).toBe(false);

    const makeCandidate = (parentIds: [number, number]) =>
      ({
        selectionId: `own:${parentIds.join('-')}`,
        source: 'own' as const,
        viewerId: 1,
        ownerName: '自己',
        rankScore: 20000,
        trainedCharaId: 1,
        cardId: 105101,
        umaId: 1051,
        name: '西野花',
        factor: { id: 3103, type: 'short' as const, stars: 3 as const },
        blueFactor: null,
        uniqueFactorStars: 0,
        whiteFactorCount: 0,
        inheritanceFactors: [],
        winSaddleIds: [],
        lineageFactors: [],
        parents: parentIds.map((umaId, idx) => ({
          trainedCharaId: idx + 10,
          cardId: umaId * 100 + 1,
          umaId,
          name: String(umaId),
          factor: { id: 1203, type: 'dirt' as const, stars: 3 as const },
          blueFactor: null,
          uniqueFactorStars: 0,
          whiteFactorCount: 0,
          inheritanceFactors: [],
          winSaddleIds: [],
        })) as any,
      }) as any;

    const parentPos = {
      uma: { id: 1051, name: '西野花', aptitudes: {} as any, relationTypes: [] },
      factor: { type: 'short' as const, stars: 3 as const },
      minimumRequirement: {
        self: { type: 'short' as const, minStars: 1 as const },
        parents: {},
        combined: {},
      },
      requiredParentUmaIds: [1053, 1010],
    };

    expect(
      capturedUmaMatchesGeneratedCandidate(
        makeCandidate([1010, 1053]),
        parentPos,
      ),
    ).toBe(true);
    expect(
      capturedUmaMatchesGeneratedCandidate(
        makeCandidate([1053, 1006]),
        parentPos,
      ),
    ).toBe(false);
  });
});
