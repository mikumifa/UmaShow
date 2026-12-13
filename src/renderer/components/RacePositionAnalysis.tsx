import { useEffect, useMemo, useRef, useState } from 'react';
import {
  laterSkills,
  hasRemainingWindow,
  loadPositionGroups,
  positionRows,
  type LaterSkill,
  type PositionGroup,
} from 'renderer/utils/racePositionAnalysis';
import { UMDB } from 'renderer/utils/umdb';
import RaceSkillName, { compareRaceSkills } from './RaceSkillName';
import EditableNumberInput from './autoResearch/EditableNumberInput';
import RaceCourseDiagram from './RaceCourseDiagram';

type Horse = {
  key: string;
  name: string;
  trainerName: string;
  status: { label: string; value: number | string }[];
  skillStats: { skillId: number; label: string }[];
};

type Props = {
  archiveId: string;
  horseKey: string;
  horses: Horse[];
  page: 'overview' | 'position';
};

const field =
  'rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900';
const hint = 'text-xs leading-5 text-gray-500';
function percent(count: number, total: number) {
  return total ? `${((count / total) * 100).toFixed(1)}%` : '—';
}

function Rate({
  count,
  total,
  color = 'bg-blue-500',
}: {
  count: number;
  total: number;
  color?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
      <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-gray-100">
        <span
          className={`block h-full rounded-full ${color}`}
          style={{ width: total ? percent(count, total) : 0 }}
        />
      </span>
      <span className="w-14 text-right font-medium">
        {percent(count, total)}
      </span>
      <span className="w-10 text-right text-xs text-gray-500">
        {total ? count : '—'}
      </span>
    </span>
  );
}

type AnalysisContext = Pick<Props, 'horseKey' | 'horses'> & {
  group: PositionGroup;
  archive: Awaited<ReturnType<typeof loadPositionGroups>>;
};

function horseLabel(horse: Horse) {
  const speed = horse.status.find((item) => item.label === '速')?.value;
  return [horse.name.split(' / ')[0], speed && `速 ${speed}`, horse.trainerName]
    .filter(Boolean)
    .join(' · ');
}

function ActivationCell({
  stat,
  total,
  all,
  learned,
}: {
  stat?: LaterSkill;
  total: number;
  all?: boolean;
  learned: boolean;
}) {
  if (!total) return <span className={hint}>无样本</span>;
  if (!stat && !learned) return <span className={hint}>未习得</span>;
  const count = (all ? stat?.count : stat?.atRank) ?? 0;
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className={count ? 'font-medium text-gray-900' : 'text-gray-500'}>
        {percent(count, total)}
      </span>
      <span className="w-14 text-xs text-gray-500">
        {count}/{total}
      </span>
    </span>
  );
}

function skillRange(stat?: LaterSkill) {
  if (!stat) return '—';
  const first = Math.ceil(stat.first);
  const last = Math.ceil(stat.last);
  return first === last ? `${first} 米` : `${first}–${last} 米`;
}

function LaterSkillList({
  group,
  archive,
  horseKey,
  horses,
  meters,
  rank,
}: AnalysisContext & { meters: number; rank: number }) {
  const [compareKey, setCompareKey] = useState('');
  const [includeCandidates, setIncludeCandidates] = useState(false);
  const current = horses.find((horse) => horse.key === horseKey);
  const reference = horses.find((horse) => horse.key === compareKey);
  const comparison = useMemo(
    () =>
      compareKey
        ? archive
            .forHorse(compareKey, group.key)
            .groups.find((g) => g.key === group.key)
        : undefined,
    [archive, compareKey, group.key],
  );
  const main = useMemo(
    () => laterSkills(group, meters, rank),
    [group, meters, rank],
  );
  const other = useMemo(
    () => comparison && laterSkills(comparison, meters, rank),
    [comparison, meters, rank],
  );
  const learned = new Map(current?.skillStats.map((s) => [s.skillId, s.label]));
  const compared = new Map(
    reference?.skillStats.map((s) => [s.skillId, s.label]),
  );
  const observed = new Set([
    ...main.skills.keys(),
    ...(other?.skills.keys() ?? []),
  ]);
  const candidates = Array.from(
    new Set([...learned.keys(), ...compared.keys()]),
  ).filter((id) => !observed.has(id) && hasRemainingWindow(id, group, meters));
  const ids = [...observed, ...(includeCandidates ? candidates : [])].sort(
    compareRaceSkills,
  );
  return (
    <section aria-label="后续技能" className="border-t border-gray-200 pt-3">
      <div className="overflow-x-auto md:overflow-visible">
        <table className="w-full min-w-[620px] text-right text-sm tabular-nums">
          <thead className="sticky top-0 z-10 bg-gray-50 text-xs text-gray-600">
            <tr>
              <td colSpan={4} className="p-0">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white py-2 text-left text-sm text-gray-800">
                  <h4 className="font-semibold">
                    {meters} 米之后的技能{' '}
                    <span className="ml-1 text-xs font-normal text-gray-500">
                      途中第 {rank} 名 · {main.atRank} 场
                    </span>
                  </h4>
                  <label
                    htmlFor="race-candidates"
                    className="flex items-center gap-1.5 text-xs text-gray-600"
                    title="按距离、阶段和赛道条件粗筛，未验证动态条件和技能冷却"
                  >
                    <input
                      type="checkbox"
                      id="race-candidates"
                      checked={includeCandidates}
                      onChange={(e) => setIncludeCandidates(e.target.checked)}
                    />
                    含未实测候选（{candidates.length}）
                  </label>
                  <label
                    htmlFor="compare-race-skills"
                    className="flex items-center gap-2 text-xs text-gray-600"
                  >
                    对比
                    <select
                      id="compare-race-skills"
                      className={`${field} max-w-[19rem]`}
                      value={compareKey}
                      onChange={(e) => setCompareKey(e.target.value)}
                    >
                      <option value="">当前马娘 · 全部位次</option>
                      {horses.map((horse, i) => (
                        <option key={horse.key} value={horse.key}>
                          {i + 1}. {horseLabel(horse)}
                          {horse.key === horseKey ? '（当前）' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </td>
            </tr>
            <tr>
              <th className="px-3 py-2 text-left font-medium">技能</th>
              <th className="px-3 py-2 font-medium">实测范围</th>
              <th className="px-3 py-2 font-medium text-blue-800">
                当前 · 第 {rank} 名
              </th>
              <th className="px-3 py-2 font-medium text-violet-800">
                {reference ? `对比 · 第 ${rank} 名` : '全部位次'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 border-b border-gray-200">
            {ids.map((id) => {
              const stat = main.skills.get(id);
              const second = other?.skills.get(id);
              const label =
                learned.get(id) ?? compared.get(id) ?? UMDB.skillName(id);
              return (
                <tr key={id} className="hover:bg-gray-50">
                  <td className="max-w-[18rem] px-3 py-1.5 text-left">
                    <RaceSkillName skillId={id} label={label} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-1 text-xs text-gray-600">
                    {!observed.has(id) ? (
                      '条件候选'
                    ) : (
                      <>
                        <div className={reference ? 'text-blue-800' : ''}>
                          {skillRange(stat)}
                        </div>
                        {reference && (
                          <div className="text-violet-800">
                            {skillRange(second)}
                          </div>
                        )}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <ActivationCell
                      stat={stat}
                      learned={learned.has(id)}
                      total={main.atRank}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    {other ? (
                      <ActivationCell
                        stat={second}
                        learned={compared.has(id)}
                        total={other.atRank}
                      />
                    ) : (
                      <ActivationCell
                        stat={stat}
                        learned={learned.has(id)}
                        total={main.total}
                        all
                      />
                    )}
                  </td>
                </tr>
              );
            })}
            {!ids.length && (
              <tr>
                <td colSpan={4} className="py-4 text-center text-gray-500">
                  {meters === group.length
                    ? '已到终点'
                    : '此位置之后没有技能发动记录'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className={`mt-1 ${hint}`}>
        列出各位次回放中在此处之后发动过的技能。位置为全部位次的实测范围，发动率按场次计算，同场重复发动只计一次。
        {includeCandidates &&
          '条件候选仅按距离、阶段和赛道等条件粗筛，实际发动还受位次变化、技能冷却等影响。'}
      </p>
    </section>
  );
}

function PositionBreakdown({
  group,
  horses,
  horseKey,
  archive,
  active,
}: AnalysisContext & {
  active: boolean;
}) {
  const [meters, setMeters] = useState(Math.max(1, group.length - 200));
  const [rank, setRank] = useState<number>();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const rows = useMemo(() => positionRows(group, meters), [group, meters]);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const selected = rank
    ? rows[rank - 1]
    : rows.reduce((best, row) => (row.count > best.count ? row : best));
  const { length, course } = group;
  const selectedRank = selected.rank;
  useEffect(() => {
    if (active && rank == null) setRank(selectedRank);
  }, [active, rank, selectedRank]);
  useEffect(() => {
    if (!active) return undefined;
    const move = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing ||
        !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)
      )
        return;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches('textarea, select, input:not([type="range"])'))
      )
        return;
      event.preventDefault();
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        setRank(selectedRank);
        setMeters((m) =>
          Math.max(1, Math.min(length, m + (key === 'ArrowRight' ? 1 : -1))),
        );
        return;
      }
      const next = Math.max(
        1,
        Math.min(group.runners, selectedRank + (key === 'ArrowDown' ? 1 : -1)),
      );
      setRank(next);
      const selectedButton = buttons.current[selectedRank];
      const scrollPane = selectedButton?.closest('[data-position-scroll]');
      if (
        selectedButton &&
        scrollPane &&
        selectedButton.getBoundingClientRect().bottom >=
          scrollPane.getBoundingClientRect().top
      ) {
        buttons.current[next]?.focus({ preventScroll: true });
        buttons.current[next]?.scrollIntoView?.({ block: 'nearest' });
      }
    };
    window.addEventListener('keydown', move);
    return () => window.removeEventListener('keydown', move);
  }, [active, group.runners, length, selectedRank, setMeters]);
  const straight = course?.straights.at(-1)?.start;
  const points = [
    { label: '中点', m: Math.round(length / 2) },
    { label: '终盘起点', m: Math.ceil((length * 2) / 3) },
    ...(straight ? [{ label: '最终直线', m: Math.ceil(straight) }] : []),
    { label: '剩余 200 米', m: length - 200 },
    { label: '终点', m: length },
  ];
  return (
    <div className="space-y-3 tabular-nums">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label="后退 1 米"
          title="后退 1 米（←）"
          className="rounded-md border border-gray-300 px-2 py-1.5 text-blue-700 enabled:hover:bg-blue-50 disabled:text-gray-400"
          disabled={meters <= 1}
          onClick={() => setMeters(meters - 1)}
        >
          −1 米
        </button>
        <label
          htmlFor="race-analysis-point"
          className="flex items-center gap-2"
        >
          距起点
          <EditableNumberInput
            id="race-analysis-point"
            integer
            min={1}
            max={length}
            value={meters}
            onValueChange={setMeters}
            className={`${field} w-24`}
          />
          米
        </label>
        <button
          type="button"
          aria-label="前进 1 米"
          title="前进 1 米（→）"
          className="rounded-md border border-gray-300 px-2 py-1.5 text-blue-700 enabled:hover:bg-blue-50 disabled:text-gray-400"
          disabled={meters >= length}
          onClick={() => setMeters(meters + 1)}
        >
          +1 米
        </button>
        <span className="mr-auto text-gray-500">剩余 {length - meters} 米</span>
        {points.map(({ label, m }) => (
          <button
            key={label}
            type="button"
            title={`${m} 米`}
            aria-pressed={meters === m}
            onClick={() => setMeters(m)}
            className={`rounded-md px-2 py-1.5 text-xs ${meters === m ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-blue-50'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <RaceCourseDiagram group={group} meters={meters} onChange={setMeters} />
      <div className="grid gap-5 md:grid-cols-[1.6fr_1fr]">
        <div>
          <h4 className="mb-2 font-semibold">
            {meters} 米处的位次分布{' '}
            <span className="text-xs font-normal text-gray-500">
              共 {total} 场
            </span>
          </h4>
          <div className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200">
            <div className="grid grid-cols-[3.25rem_1fr_1fr] gap-3 bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <span>位次</span>
              <span className="text-right">出现占比 · 场数</span>
              <span className="text-right">胜率 · 胜场</span>
            </div>
            {rows.map((row) => (
              <button
                type="button"
                key={row.rank}
                ref={(button) => {
                  buttons.current[row.rank] = button;
                }}
                onClick={() => setRank(row.rank)}
                aria-pressed={row === selected}
                className={`grid w-full grid-cols-[3.25rem_1fr_1fr] items-center gap-3 px-3 py-2 text-left focus-visible:outline-offset-[-2px] ${row === selected ? 'bg-blue-50 text-blue-800' : 'hover:bg-gray-50'}`}
              >
                <span>第 {row.rank} 名</span>
                <Rate count={row.count} total={total} />
                <Rate
                  count={row.finishes[0]}
                  total={row.count}
                  color="bg-violet-500"
                />
              </button>
            ))}
          </div>
        </div>
        <div aria-live="polite">
          <h4 className="mb-2 font-semibold">
            途中第 {selected.rank} 名 → 完赛名次{' '}
            <span className="text-xs font-normal text-gray-500">
              {selected.count} 场
            </span>
          </h4>
          <div className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200">
            <div className="flex justify-between bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <span>完赛</span>
              <span>占比 · 场数</span>
            </div>
            {selected.finishes.map((count, i) => (
              <div
                key={i}
                className="grid grid-cols-[3.25rem_1fr] items-center gap-3 px-3 py-2"
              >
                <span>第 {i + 1} 名</span>
                <Rate
                  count={count}
                  total={selected.count}
                  color="bg-violet-500"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className={hint}>
        点选途中位次查看完赛分布。按这匹马经过所选位置时的回放帧插值估算，终点采用正式名次。无样本时显示
        —。
      </p>
      <LaterSkillList
        archive={archive}
        horses={horses}
        horseKey={horseKey}
        group={group}
        meters={meters}
        rank={selectedRank}
      />
    </div>
  );
}

export default function RacePositionAnalysis({
  archiveId,
  horseKey,
  page,
  horses,
}: Props) {
  const [archive, setArchive] =
    useState<Awaited<ReturnType<typeof loadPositionGroups>>>();
  const [groupKey, setGroupKey] = useState('');
  const [message, setMessage] = useState('正在读取存档…');
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setFailed(false);
      setMessage('正在读取存档…');
      try {
        const records = await window.electron.race.list(archiveId);
        if (cancelled) return;
        const result = await loadPositionGroups(
          records,
          () => cancelled,
          (n) => setMessage(`正在解析回放 ${n}/${records.length}…`),
        );
        if (cancelled) return;
        setArchive(result);
        setMessage('没有可分析的回放，请检查赛道、闸位和比赛记录是否完整。');
      } catch {
        if (cancelled) return;
        setFailed(true);
        setMessage('读取存档失败');
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [archiveId, retry]);

  const analysis = useMemo(
    () => archive?.forHorse(horseKey, groupKey),
    [archive, horseKey, groupKey],
  );
  const group =
    analysis?.groups.find((g) => g.key === groupKey) ?? analysis?.groups[0];
  useEffect(() => {
    if (!groupKey && group) setGroupKey(group.key);
  }, [group, groupKey]);
  if (page === 'overview' && !group) return null;
  if (!archive || !analysis || !group)
    return (
      <div role="status" className="p-8 text-center text-sm text-gray-500">
        {message}
        {failed && (
          <button
            type="button"
            className="ml-2 text-blue-700"
            onClick={() => setRetry(retry + 1)}
          >
            重试
          </button>
        )}
      </div>
    );
  const label = (g: PositionGroup) =>
    `${g.name} · ${g.length} 米 · ${g.runners} 人 · ${g.samples.length} 场`;
  return (
    <div
      className={`min-h-0 flex-col text-sm text-gray-800 ${page === 'overview' ? 'hidden' : 'flex'}`}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-5 py-3 text-xs text-gray-500">
        {analysis.groups.length > 1 ? (
          <select
            aria-label="赛道与参赛人数"
            className={field}
            value={group.key}
            onChange={(e) => setGroupKey(e.target.value)}
          >
            {analysis.groups.map((g) => (
              <option key={g.key} value={g.key}>
                {label(g)}
              </option>
            ))}
          </select>
        ) : (
          label(group)
        )}
        {analysis.skipped > 0 && (
          <span>已跳过 {analysis.skipped} 条不完整记录</span>
        )}
        {!group.samples.length && (
          <span role="status">这匹马在当前赛道和人数下没有可用回放。</span>
        )}
      </div>
      <div
        data-position-scroll
        className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-4"
      >
        <PositionBreakdown
          key={group.key}
          group={group}
          horses={horses}
          horseKey={horseKey}
          archive={archive}
          active={page === 'position'}
        />
      </div>
    </div>
  );
}
