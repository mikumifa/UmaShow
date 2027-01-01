import { memo, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { WandSparkles } from 'lucide-react';
import { PlannerButton } from 'renderer/components/succession/PlannerComponents';
import type { PlanningAptitudes } from 'renderer/utils/raceScheduleOptimizer';
import { designSaddleSchedule } from 'renderer/utils/saddleSchedule';
import {
  PLANNER_CATALOG,
  planningDate,
} from 'renderer/utils/racePlannerCatalog';
import { OfflineScheduleHeader } from './OfflineDesignSettings';
import BreedingScheduleDialog from './BreedingScheduleDialog';
import RaceSchedulePicker from './RaceSchedulePicker';
import { normalizeRaceSelection } from './shared';
import { uafRaceCalendar } from './uafCareer';
import type { Dashboard, RaceOption } from './types';

type Parent = Dashboard['parents'][number];

type Props = {
  cardId: number;
  races: RaceOption[];
  parents?: Parent[];
  selectedParents?: Array<Parent | undefined>;
  aptitudes?: PlanningAptitudes;
  disabled?: boolean;
  selectedRaceIds: number[];
  setSelectedRaceIds: Dispatch<SetStateAction<number[]>>;
  error?: string;
};

function UafRaceSchedule({
  cardId,
  races,
  parents = [],
  selectedParents = [],
  aptitudes,
  disabled = false,
  selectedRaceIds,
  setSelectedRaceIds,
  error,
}: Props) {
  const [showReferences, setShowReferences] = useState(false);
  const [designError, setDesignError] = useState('');
  const calendar = useMemo(
    () => (cardId ? uafRaceCalendar(cardId) : undefined),
    [cardId],
  );
  const options = useMemo<RaceOption[]>(() => {
    if (!calendar || calendar.error) return [];
    const byId = new Map(races.map((race) => [race.id, race]));
    return calendar.races.flatMap(({ id, turn, name, programId }) => {
      const locked = calendar.lockedRaces[turn]?.includes(id);
      if (!locked && !calendar.allowed.has(id)) return [];
      const details = byId.get(id);
      if (details) return [{ ...details, turn }];
      // The selectable catalog omits some mandatory races, including debuts.
      if (!locked) return [];
      return [
        {
          id,
          turn,
          name,
          program_id: programId,
          date: planningDate(turn),
          type: '生涯目标',
          terrain: '',
          distance: '',
          venue: '',
          thumbnail_id: PLANNER_CATALOG.programs[programId]?.thumbnailId ?? 0,
        },
      ];
    });
  }, [calendar, races]);
  const validIds = useMemo(
    () =>
      normalizeRaceSelection(
        selectedRaceIds.filter(
          (id) => !calendar?.error && calendar?.allowed.has(id),
        ),
        options,
      ),
    [calendar, options, selectedRaceIds],
  );
  const conflictCount = selectedRaceIds.length - validIds.length;
  const message = designError || error || calendar?.error;
  const ranks = aptitudes ?? PLANNER_CATALOG.characters.find(
    (entry) => entry.id === Math.floor(cardId / 100),
  )?.aptitudes;
  const applySchedule = (horses: Pick<Parent, 'win_saddle_ids'>[]) => {
    if (!calendar || !ranks || disabled) return;
    setShowReferences(false);
    try {
      // The online preset accepts only races in the client's selectable catalog.
      // Keep mandatory races in the optimizer so it can account for streaks.
      const selectable = new Set(options.map(({ id }) => id));
      const { raceIds } = designSaddleSchedule(
        { ...calendar, races: calendar.races.filter(({ id }) => selectable.has(id)) },
        ranks,
        [],
        false,
        horses.map((horse) => horse.win_saddle_ids),
      );
      if (!raceIds.length) {
        setDesignError('没有可追加的匹配比赛，已保留原赛程。');
        return;
      }
      setSelectedRaceIds(raceIds);
      setDesignError('');
    } catch (caught) {
      setDesignError((caught as Error).message);
    }
  };
  return (
    <section
      id="career-uaf-races"
      className="scroll-mt-28 rounded-lg border border-gray-200 bg-gray-50/60 p-4"
    >
      <OfflineScheduleHeader>
        <div className="ml-auto flex flex-wrap items-center gap-3">
        {calendar && !calendar.error && (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
            已选 {validIds.length} 场额外比赛
          </span>
        )}
        <PlannerButton
          size="small"
          disabled={disabled || !ranks || !calendar || Boolean(calendar.error)}
          onClick={() => {
            setDesignError('');
            setShowReferences(true);
          }}
        >
          <WandSparkles size={15} />
          一键设置种马赛程
        </PlannerButton>
        </div>
      </OfflineScheduleHeader>
      {showReferences && !disabled && (
        <BreedingScheduleDialog
          open
          onClose={() => setShowReferences(false)}
          parents={parents}
          selectedParents={selectedParents}
          onSelectParents={applySchedule}
          onSelectAncestors={applySchedule}
          onSelectReferenceHorse={(horse) => applySchedule([horse])}
        />
      )}
      {message && (
        <p role="alert" className="mt-3 text-data font-medium text-rose-700">
          {message}
        </p>
      )}
      {!calendar && !message && (
        <p className="mt-3 text-data text-slate-500">请先选择育成马娘</p>
      )}
      {calendar && conflictCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-data text-amber-800">
          <span>{conflictCount} 场比赛不可用或日期冲突</span>
          <button
            type="button"
            className="font-semibold underline underline-offset-4"
            disabled={disabled}
            onClick={() => {
              setDesignError('');
              setSelectedRaceIds(validIds);
            }}
          >
            移除冲突比赛
          </button>
        </div>
      )}
      {calendar && !calendar.error && (
        <RaceSchedulePicker
          key={cardId}
          races={options}
          lockedRaces={calendar.lockedRaces}
          selectedRaceIds={validIds}
          setSelectedRaceIds={disabled ? undefined : (value) => {
            setDesignError('');
            setSelectedRaceIds(value);
          }}
        />
      )}
    </section>
  );
}

export default memo(UafRaceSchedule);
