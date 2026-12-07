/* eslint-disable jsx-a11y/label-has-associated-control */
import { Dispatch, ReactNode, SetStateAction, useEffect, useMemo, useState } from 'react';
import { WandSparkles } from 'lucide-react';
import { designSaddleSchedule } from 'renderer/utils/saddleSchedule';
import type { PlanningAptitudes, ScheduleResult } from 'renderer/utils/raceScheduleOptimizer';
import {
  PlannerButton,
  PlannerFactorBadge,
  PlannerFactorList,
} from 'renderer/components/succession/PlannerComponents';
import {
  RACE_PLANNER_STORAGE_KEY,
  storedPlannerFanBonus,
} from 'renderer/utils/racePlannerPreferences';
import {
  buildPlanningCalendar,
  PLANNER_CATALOG,
  PLANNING_SCENARIOS,
  planningDate,
} from 'renderer/utils/racePlannerCatalog';
import {
  designOfflineCareer,
  isOwnDesignParent,
  recommendOfflineLineages,
  OfflineDesign,
} from 'renderer/utils/offlineCareerDesign';
import BreedingScheduleDialog from './BreedingScheduleDialog';
import { Dashboard, RaceOption } from './types';
import RaceSchedulePicker from './RaceSchedulePicker';
import Toggle from './Toggle';
import { getSharedStorageItem } from './shared';

type Props = {
  design: OfflineDesign;
  setDesign: Dispatch<SetStateAction<OfflineDesign>>;
  charaId: number;
  changeScenario: (id: number) => void;
  parents: Dashboard['parents'];
  selectedParent1: string;
  selectedParent2: string;
  setParents: (first: string, second: string) => void;
  busy: string;
};

export function OfflineScheduleHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-caption font-semibold text-white">
          4
        </span>
        <h3 className="text-section font-semibold text-gray-800">赛程设置</h3>
      </div>
      {children}
    </header>
  );
}

export function OfflineCustomSchedule({
  design,
  setDesign,
  charaId,
  scenarioId,
  aptitudes,
  parents = [],
  selectedParents = [],
  onApplySchedule,
  onLocalChange,
  disabled = false,
}: Pick<Props, 'design' | 'setDesign' | 'charaId'> & {
  scenarioId: number;
  aptitudes?: PlanningAptitudes;
  parents?: Dashboard['parents'];
  selectedParents?: Array<Dashboard['parents'][number] | undefined>;
  onApplySchedule?: () => void;
  onLocalChange?: (local: boolean) => void;
  disabled?: boolean;
}) {
  const [designError, setDesignError] = useState('');
  const [designModalOpen, setDesignModalOpen] = useState(false);
  const calendar = useMemo(
    () => buildPlanningCalendar(charaId, scenarioId || 5, design.routeId),
    [charaId, scenarioId, design.routeId],
  );
  const ranks =
    aptitudes ??
    PLANNER_CATALOG.characters.find((uma) => uma.id === charaId)?.aptitudes;
  const supported = PLANNING_SCENARIOS.some(
    (scenario) => scenario.id === scenarioId,
  );
  const applyReferenceSchedule = (referenceHorses: Dashboard['parents']) => {
    if (!ranks || !supported) return;
    try {
      const { raceIds } = designSaddleSchedule(
        calendar,
        ranks,
        design.fixedIds,
        false,
        referenceHorses.map((horse) => horse.win_saddle_ids),
      );
      setDesign((current) => ({ ...current, source: 'custom', raceIds }));
      onApplySchedule?.();
      setDesignError('');
      setDesignModalOpen(false);
    } catch (caught) {
      setDesignError((caught as Error).message);
      setDesignModalOpen(false);
    }
  };
  const options = useMemo<RaceOption[]>(
    () =>
      calendar.races
        .filter((race) =>
          calendar.fixedRaces[race.turn]
            ? calendar.fixedRaces[race.turn].includes(race.id)
            : !calendar.blockedTurns.includes(race.turn),
        )
        .map((race) => ({
          id: race.id,
          program_id: race.programId,
          turn: race.turn,
          name: race.name,
          date: planningDate(race.turn),
          type:
            (
              {
                100: 'GI',
                200: 'GII',
                300: 'GIII',
                400: 'OP',
                700: 'PRE-OP',
                800: '未胜利',
                900: '出道',
                1000: 'EX',
              } as Record<number, string>
            )[race.grade] || '其他',
          terrain: race.ground === 'turf' ? '草地' : '泥地',
          distance: {
            short: '短距离',
            mile: '英里',
            middle: '中距离',
            long: '长距离',
          }[race.distanceType],
          venue: '',
          thumbnail_id:
            PLANNER_CATALOG.programs[String(race.programId)]?.thumbnailId || 0,
        })),
    [calendar],
  );
  return (
    <>
      <OfflineScheduleHeader>
        <div className="ml-auto flex items-center gap-3 whitespace-nowrap">
          {design.goal === 'breeding' && (
            <PlannerButton
              size="small"
              onClick={() => {
                setDesignError('');
                setDesignModalOpen(true);
              }}
              disabled={disabled || !charaId || !supported || !ranks}
            >
              <WandSparkles size={15} /> 一键设置
            </PlannerButton>
          )}
          {onLocalChange && (
            <label className="flex min-h-11 items-center gap-2 text-label">
              本地
              <Toggle
                label="本地"
                checked={design.source === 'custom'}
                disabled={disabled}
                onChange={onLocalChange}
              />
            </label>
          )}
        </div>
      </OfflineScheduleHeader>
      {design.goal === 'breeding' && designError && (
        <p role="alert" className="mt-3 text-label text-red-600">{designError}</p>
      )}
      {design.source === 'custom' && (
        charaId && supported ? (
          <RaceSchedulePicker
            races={options}
            lockedRaces={calendar.fixedRaces}
            selectedRaceIds={design.raceIds}
            setSelectedRaceIds={disabled ? undefined : (value) =>
              setDesign((current) => ({
                ...current,
                raceIds: typeof value === 'function' ? value(current.raceIds) : value,
              }))
            }
          />
        ) : (
          <p className="mt-4 text-label text-gray-500">
            {charaId ? '请选择有本地赛历的育成剧本' : '先选择育成马娘'}
          </p>
        )
      )}
      {design.goal === 'breeding' && (
        <BreedingScheduleDialog
          open={designModalOpen}
          onClose={() => setDesignModalOpen(false)}
          parents={parents}
          selectedParents={selectedParents}
          onSelectParents={(horses) => applyReferenceSchedule(horses)}
          onSelectReferenceHorse={(horse) => applyReferenceSchedule([horse])}
        />
      )}
    </>
  );
}

function ScheduleYield({
  schedule,
  goal,
}: {
  schedule: ScheduleResult;
  goal: OfflineDesign['goal'];
}) {
  return (
    <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 sm:max-w-sm">
      <div>
        <dt className="text-caption text-slate-500">期望粉丝</dt>
        <dd
          className={`text-data font-semibold tabular-nums ${
            goal === 'fans' ? 'text-indigo-700' : 'text-slate-900'
          }`}
        >
          {Math.round(schedule.expectedFans).toLocaleString('zh-CN')}
        </dd>
      </div>
      <div>
        <dt className="text-caption text-slate-500">期望掉钻次数</dt>
        <dd
          className={`text-data font-semibold tabular-nums ${
            goal === 'jewels' ? 'text-indigo-700' : 'text-slate-900'
          }`}
        >
          {schedule.expectedDrops.toFixed(2)} 次
        </dd>
      </div>
    </dl>
  );
}

export default function OfflineDesignSettings({
  design,
  setDesign,
  charaId,
  changeScenario,
  parents,
  selectedParent1,
  selectedParent2,
  setParents,
  busy,
}: Props) {
  const [result, setResult] = useState<ReturnType<
    typeof designOfflineCareer
  > | null>(null);
  const [error, setError] = useState('');
  const [designing, setDesigning] = useState(false);
  useEffect(() => {
    if (
      result &&
      (design.source !== 'custom' ||
        design.raceIds !== result.raceIds ||
        (result.best?.parents[0].selection_id ?? '') !== selectedParent1 ||
        (result.best?.parents[1].selection_id ?? '') !== selectedParent2)
    )
      setResult(null);
  }, [result, selectedParent1, selectedParent2, design.source, design.raceIds]);
  const character = PLANNER_CATALOG.characters.find(
    (item) => item.id === charaId,
  );
  const patch = (values: Partial<OfflineDesign>) => {
    setDesign((current) => ({ ...current, ...values }));
    setResult(null);
    setError('');
  };
  const oneClick = async () => {
    if (!character) return;
    setDesigning(true);
    setError('');
    // Allow the button's pending state to paint before the local search.
    await new Promise((resolve) => {
      window.setTimeout(resolve, 0);
    });
    try {
      const next = designOfflineCareer(
        character,
        design,
        parents.filter(isOwnDesignParent),
        storedPlannerFanBonus(getSharedStorageItem(RACE_PLANNER_STORAGE_KEY)),
      );
      changeScenario(5);
      setParents(
        next.best?.parents[0].selection_id || '',
        next.best?.parents[1].selection_id || '',
      );
      setDesign((current) => ({
        ...current,
        source: 'custom',
        raceIds: next.raceIds,
        inheritance: next.demands.map((demand) => demand.key),
        targets: Object.fromEntries(
          next.demands.map((demand) => [demand.key, demand.target]),
        ),
      }));
      setResult(next);
    } catch (caught) {
      setResult(null);
      setError((caught as Error).message);
    } finally {
      setDesigning(false);
    }
  };
  return (
    <section className="space-y-3 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-1 text-section">养成目标</strong>
          {(
            [
              ['breeding', '种马'],
              ['jewels', '挂钻'],
              ['fans', '刷粉丝'],
            ] as const
          ).map(([goal, label]) => (
            <button
              key={goal}
              type="button"
              disabled={!!busy || designing}
              aria-pressed={design.goal === goal}
              className={`rounded-lg border px-3 py-1.5 text-data ${design.goal === goal ? 'border-indigo-400 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600'}`}
              onClick={() => {
                patch({ goal });
                if (goal !== 'breeding') changeScenario(5);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {design.goal !== 'breeding' && (
          <PlannerButton
            onClick={oneClick}
            disabled={!character || !!busy || designing}
            className="w-full justify-center sm:w-auto"
          >
            <WandSparkles size={15} />
            {designing ? '设计中…' : '一键设计'}
          </PlannerButton>
        )}
      </div>
      {error && (
        <p role="alert" className="text-label text-red-600">
          {error}
        </p>
      )}
      {result && (
        <div
          role="status"
          className="space-y-3 rounded-lg border border-slate-200/80 bg-white p-3 text-label"
        >
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <strong className="text-data text-slate-900">
                {result.best
                  ? '已填入种马与赛程'
                  : '赛程已生成 · 待补齐两位自有种马'}
              </strong>
              <span className="shrink-0 text-caption font-medium tabular-nums text-slate-500">
                {result.schedule.raceCount + result.schedule.automaticRaces.length} 场
              </span>
            </div>
            {result.best && (
              <ScheduleYield schedule={result.schedule} goal={design.goal} />
            )}
          </div>
          {result.theoretical && (
            <div className="space-y-2.5 border-t border-slate-200/80 pt-2.5">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <strong className="text-data text-slate-900">理论最优</strong>
                  <span className="shrink-0 text-caption font-medium tabular-nums text-slate-500">
                    {result.theoretical.schedule.raceCount +
                      result.theoretical.schedule.automaticRaces.length}{' '}
                    场
                  </span>
                </div>
                <ScheduleYield
                  schedule={result.theoretical.schedule}
                  goal={design.goal}
                />
              </div>
              {result.theoretical.demands.length > 0 ? (
                <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2.5">
                  <span className="shrink-0 text-caption font-medium text-slate-600">
                    所需红因子
                  </span>
                  <PlannerFactorList
                    compact
                    factors={result.theoretical.demands.map(({ key, label, stars }) => ({
                      id: key, name: label, stars, tone: 'aptitude',
                    }))}
                  />
                </div>
              ) : (
                <p className="text-caption text-slate-500">
                  初始适应性已满足，无需额外红因子。
                </p>
              )}
              {!result.best && result.theoretical.demands.length > 0 && (
                <details className="pt-0.5">
                  <summary className="cursor-pointer text-caption font-medium text-rose-700">
                    查看两侧因子分配
                  </summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {recommendOfflineLineages(result.theoretical.demands).map(
                      (plan, index) => (
                        <div
                          key={JSON.stringify(plan)}
                          className="rounded-lg border border-rose-100 p-2"
                        >
                          <span className="text-gray-500">方案 {index + 1}</span>
                          {[plan.first, plan.second].map((slots, side) => (
                            <div
                              key={side}
                              className="mt-1 flex flex-wrap items-center gap-1"
                            >
                              <span className="text-gray-500">
                                种马 {side + 1}
                              </span>
                              {slots.map((slot) => (
                                <PlannerFactorBadge
                                  key={slot.label}
                                  factor={{
                                    id: slot.label,
                                    name: slot.label,
                                    stars: 3,
                                    count: slot.count,
                                    tone: 'aptitude',
                                  }}
                                />
                              ))}
                            </div>
                          ))}
                        </div>
                      ),
                    )}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
