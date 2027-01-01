import { memo, useMemo, type Dispatch, type SetStateAction } from 'react';
import {
  PLANNER_CATALOG,
  planningDate,
} from 'renderer/utils/racePlannerCatalog';
import { OfflineScheduleHeader } from './OfflineDesignSettings';
import RaceSchedulePicker from './RaceSchedulePicker';
import { normalizeRaceSelection } from './shared';
import { uafRaceCalendar } from './uafCareer';
import type { RaceOption } from './types';

type Props = {
  cardId: number;
  races: RaceOption[];
  selectedRaceIds: number[];
  setSelectedRaceIds: Dispatch<SetStateAction<number[]>>;
  error?: string;
};

function UafRaceSchedule({
  cardId,
  races,
  selectedRaceIds,
  setSelectedRaceIds,
  error,
}: Props) {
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
  const message = error || calendar?.error;
  return (
    <section
      id="career-uaf-races"
      className="scroll-mt-28 rounded-lg border border-gray-200 bg-gray-50/60 p-4"
    >
      <OfflineScheduleHeader>
        {calendar && !calendar.error && (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
            已选 {validIds.length} 场额外比赛
          </span>
        )}
      </OfflineScheduleHeader>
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
            onClick={() => setSelectedRaceIds(validIds)}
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
          setSelectedRaceIds={setSelectedRaceIds}
        />
      )}
    </section>
  );
}

export default memo(UafRaceSchedule);
