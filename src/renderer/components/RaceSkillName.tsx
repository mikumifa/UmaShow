import skillData from '../../../assets/data/skill_data.json';
import AssetIcon from './trainingHistory/AssetIcon';

const kinds = {
  unique: { order: 0, name: '本体', style: 'bg-violet-100 text-violet-800' },
  evolved: { order: 1, name: '进化', style: 'bg-pink-100 text-pink-800' },
  inherited: { order: 2, name: '继承', style: 'bg-sky-100 text-sky-800' },
  normal: { order: 3, name: '普通', style: 'bg-gray-100 text-gray-700' },
  gold: { order: 3, name: '金技', style: 'bg-amber-100 text-amber-900' },
};

function skillKind(skillId: number) {
  const rarity = skillData[String(skillId) as keyof typeof skillData]?.rarity;
  if (rarity === 6) return kinds.evolved;
  if (String(skillId).startsWith('9')) return kinds.inherited;
  if (rarity >= 3 && rarity <= 5) return kinds.unique;
  return rarity === 2 ? kinds.gold : kinds.normal;
}

export function compareRaceSkills(a: number, b: number) {
  return skillKind(a).order - skillKind(b).order || a - b;
}

export default function RaceSkillName({
  skillId,
  label,
}: {
  skillId: number;
  label: string;
}) {
  const meta = skillData[String(skillId) as keyof typeof skillData];
  const rarity = meta?.rarity;
  const kind = skillKind(skillId);
  // Older statistics caches already have a source prefix in the label.
  const name = label.replace(/^\[(继承|本体)\]\s*/, '');
  const text = name && name !== 'Unknown Skill' ? name : `技能 ${skillId}`;
  return (
    <span
      className="flex min-w-0 items-center gap-2"
      title={`${kind.name} · ${text}（${skillId}）`}
    >
      {meta?.iconId && (
        <AssetIcon
          path={`skill_icons/${meta.iconId}.png`}
          alt=""
          className={`h-7 w-7 shrink-0 rounded-md object-contain ${rarity === 6 ? 'ring-2 ring-pink-400' : ''}`}
        />
      )}
      <span
        className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${kind.style}`}
      >
        {kind.name}
      </span>
      <span
        className={`min-w-0 truncate ${rarity === 6 ? 'font-medium text-pink-700' : ''}`}
      >
        {text}
      </span>
    </span>
  );
}
