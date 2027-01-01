import {
  createDefaultOfflineFactorSelection,
  createDefaultPreset,
} from './shared';
import type { CareerSetting, OfflineFactorSelection } from './types';
import { uafCareerPreset, upgradeUafSetting } from './uafCareerSettings';

const preset = {
  ...createDefaultPreset('UAF'),
  scenario_id: 7,
  running_style: 3,
  extra_race_list: [123],
  learn_skill_list: [
    ['200012', '保持领先'],
    ['200014', '200022'],
  ],
  learn_skill_settings: {
    '200012': {
      min_hint_level: 2,
      learn_when_affordable: true,
      purchase_turns: [15],
    },
  },
  fixed_event_choices: { '1234': 2 },
};
const factors: OfflineFactorSelection = {
  ...createDefaultOfflineFactorSelection(),
  priority_group_ids: [7, 1, 3],
  targets: [
    {
      kind: 'aptitude',
      name: '草地',
      factor_group_id: 11,
      priority: 1,
      weight: 7,
    },
    {
      kind: 'skill',
      name: '逆时针○',
      factor_group_id: 20002,
      priority: 1,
      weight: 1,
    },
    {
      kind: 'skill',
      name: '东京赛场○',
      factor_group_id: 20003,
      priority: 3,
      weight: 2,
    },
  ],
};
const legacy = { mode: 'online', factor_selection: factors } as CareerSetting;

test('migrates UAF legacy rows once, keeping empty groups, ties, and one skill per family', () => {
  const setting = upgradeUafSetting(legacy, preset);
  expect(setting.factor_selection?.priority_group_ids).toEqual([7, 1, 3, 8]);
  expect(setting.factor_selection?.targets.slice(0, 3)).toEqual(
    factors.targets,
  );
  expect(uafCareerPreset(setting, preset)).toMatchObject({
    running_style: 3,
    extra_race_list: [123],
    learn_skill_list: [['200022'], ['200032'], ['200012', '201192']],
    learn_skill_settings: preset.learn_skill_settings,
    fixed_event_choices: preset.fixed_event_choices,
  });
  expect(upgradeUafSetting(setting, preset)).toBe(setting);
  expect(legacy.factor_selection).toEqual(factors);
});

test('a copy can clear all three outer fields without reviving shared preset values', () => {
  const source = upgradeUafSetting(legacy, preset);
  const copy = {
    ...source,
    running_style: 0,
    uaf_race_ids: [],
    factor_selection: createDefaultOfflineFactorSelection(),
  };
  expect(
    uafCareerPreset(upgradeUafSetting(copy, preset), preset),
  ).toMatchObject({
    running_style: 0,
    extra_race_list: [],
    learn_skill_list: [],
  });
  expect(uafCareerPreset(source, preset).running_style).toBe(3);
  expect(preset.extra_race_list).toEqual([123]);
  expect(preset.learn_skill_list[0]).toEqual(['200012', '保持领先']);
});

test('UAF learning follows ancestor weights during direct transfer and preserves old unmatched skills', () => {
  const selected = {
    ...factors,
    enabled: false,
    transfer_mode: 'direct' as const,
    evaluation_mode: 'ancestor' as const,
  };
  const snapshot = uafCareerPreset(
    { factor_selection: selected },
    {
      ...preset,
      learn_skill_list: [['900011'], ['99999999']],
    },
  );
  expect(snapshot.learn_skill_list).toEqual([
    ['200032'],
    ['200022'],
    ['900011'],
    ['99999999'],
  ]);
  expect(snapshot).not.toHaveProperty('priority_skill_array');
  expect(upgradeUafSetting(legacy, { ...preset, scenario_id: 5 })).toBe(legacy);
});
