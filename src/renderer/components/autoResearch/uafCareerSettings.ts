import {
  localAutoResearchSkillById,
  localAutoResearchSkillByName,
} from './catalog';
import { isInheritedUniqueSkill } from './SkillSelector';
import {
  prioritySkillGroups,
  readPriorityGroups,
  writePriorityGroups,
} from './offlineCareerSkills';
import { createDefaultOfflineFactorSelection, UAF_SCENARIO_ID } from './shared';
import type { CareerSetting, OfflineFactorSelection, Preset } from './types';
import { normalizeUafTargets } from '../../../constant/uafTargets';

function targetSkill(token: string) {
  const skill =
    localAutoResearchSkillById.get(Number(token)) ??
    localAutoResearchSkillByName.get(token);
  return skill && !isInheritedUniqueSkill(skill) ? skill : undefined;
}

// Old UAF presets had a second skill list. Append its missing skills once,
// preserving existing ranks, empty groups, and ties within each legacy row.
export function upgradeUafSetting(
  setting: CareerSetting,
  preset?: Preset,
): CareerSetting {
  if (
    setting.mode === 'offline' ||
    preset?.scenario_id !== UAF_SCENARIO_ID ||
    Array.isArray(setting.uaf_race_ids)
  )
    return setting;
  const factors =
    setting.factor_selection ??
    setting.offline_factor_selection ??
    createDefaultOfflineFactorSelection();
  const groups = readPriorityGroups({
    ...factors,
    targets: factors.targets ?? [],
  });
  const used = new Set(
    groups.flatMap(({ targets }) => targets.map((t) => t.factor_group_id)),
  );
  let nextId = Math.max(0, ...groups.map(({ id }) => id)) + 1;
  (preset.learn_skill_list ?? []).forEach((row) => {
    const targets = row.flatMap((token) => {
      const skill = targetSkill(token);
      if (!skill) return [];
      const id = skill.group_id || Math.floor(skill.id / 10);
      if (used.has(id)) return [];
      used.add(id);
      return [
        {
          kind: 'skill' as const,
          factor_group_id: id,
          name: skill.name,
          weight: 1,
        },
      ];
    });
    if (targets.length) {
      groups.push({ id: nextId, targets });
      nextId += 1;
    }
  });
  return {
    ...setting,
    running_style: setting.running_style ?? preset.running_style ?? 0,
    uaf_race_ids: (preset.extra_race_list ?? []).map(Number),
    factor_selection: { ...factors, ...writePriorityGroups(groups) },
  };
}

export function uafSkillGroups(
  selection: OfflineFactorSelection,
  preset?: Preset,
) {
  // Inherited uniques and unknown IDs cannot be expressed as factor targets.
  const extra = (preset?.learn_skill_list ?? [])
    .map((row) => row.filter((token) => !targetSkill(token)))
    .filter((row) => row.length);
  return [...prioritySkillGroups(selection), ...extra];
}

// Copies can share a detailed preset. Apply the outer settings to a snapshot
// for this career only, including explicit clears and the default style (0).
export function uafCareerPreset(
  setting: Pick<
    CareerSetting,
    'running_style' | 'uaf_race_ids' | 'uaf_targets' | 'factor_selection'
  >,
  preset: Preset,
): Preset {
  if (preset.scenario_id !== UAF_SCENARIO_ID) return preset;
  const groups = setting.factor_selection
    ? uafSkillGroups(setting.factor_selection, preset)
    : undefined;
  return {
    ...preset,
    running_style: setting.running_style ?? preset.running_style ?? 0,
    extra_race_list: setting.uaf_race_ids ?? preset.extra_race_list ?? [],
    uaf_targets: normalizeUafTargets(setting.uaf_targets ?? preset.uaf_targets),
    ...(groups && {
      learn_skill_list: groups.map((row) =>
        row.map((name) =>
          String(localAutoResearchSkillByName.get(name)?.id ?? name),
        ),
      ),
      learn_skill_group_labels: groups.map((row) => row.join(' / ')),
    }),
  };
}
