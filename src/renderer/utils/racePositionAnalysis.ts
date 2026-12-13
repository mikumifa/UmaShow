import type { RaceHorseInfo, RaceRecord } from 'types/gameTypes';
import { deserializeFromBase64 } from 'umdb/RaceDataParser';
import {
  RaceSimulateEventData_SimulateEventType,
  type RaceSimulateData,
  type RaceSimulateEventData,
} from 'umdb/race_data_pb';
import courseData from '../../../assets/data/course_data.json';
import { UMDB } from './umdb';
import { getSkillAlternatives } from './skillConditionEvaluator';

export function statsHorseKey(horse: RaceHorseInfo) {
  const viewer = Number(horse.viewer_id);
  const owner = Number.isFinite(viewer)
    ? viewer
    : Number(horse.owner_viewer_id);
  const trained = Number(horse.trained_chara_id);
  return Number.isFinite(owner) && Number.isFinite(trained)
    ? `${owner}|${trained}`
    : undefined;
}

export type PositionSample = {
  finish: number;
  gate: number;
  distances: Float32Array;
  activations: Map<number, number[]>;
};

export type PositionGroup = {
  key: string;
  name: string;
  length: number;
  course?: {
    distanceType: number;
    surface: number;
    straights: { start: number; end: number }[];
    corners: { start: number; length: number }[];
    slopes: { start: number; length: number; slope: number }[];
  };
  runners: number;
  samples: PositionSample[];
};

function lowerBound(size: number, reached: (index: number) => boolean) {
  let low = 0;
  let high = size;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (reached(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

// All horses in one race share a single distance matrix.
function readFrames(data: RaceSimulateData) {
  const { frame, horseResult } = data;
  const runners = horseResult.length;
  if (!runners || frame.length < 2) return undefined;
  const distances = new Float32Array(frame.length * runners);
  const times = new Float32Array(frame.length);
  for (let i = 0; i < frame.length; i += 1) {
    const { time, horseFrame } = frame[i];
    if (
      horseFrame.length !== runners ||
      time == null ||
      !Number.isFinite(time) ||
      (i && time < times[i - 1])
    )
      return undefined;
    times[i] = time;
    for (let j = 0; j < runners; j += 1) {
      const { distance } = horseFrame[j];
      if (distance == null || !Number.isFinite(distance)) return undefined;
      distances[i * runners + j] = distance;
    }
  }
  const skillsByGate = new Map<number, RaceSimulateEventData[]>();
  data.event.forEach(({ event }) => {
    if (event?.type !== RaceSimulateEventData_SimulateEventType.SKILL) return;
    const gate = event.param[0];
    const events = skillsByGate.get(gate) ?? [];
    events.push(event);
    skillsByGate.set(gate, events);
  });
  return { distances, times, skillsByGate };
}

function positionSample(
  data: RaceSimulateData,
  {
    distances,
    times,
    skillsByGate,
  }: NonNullable<ReturnType<typeof readFrames>>,
  gate: number,
  length: number,
) {
  const { frame, horseResult } = data;
  const runners = horseResult.length;
  const finish = (horseResult[gate]?.finishOrder ?? -1) + 1;
  if (finish < 1 || finish > runners) return undefined;
  for (let i = gate + runners; i < distances.length; i += runners) {
    if (distances[i] < distances[i - runners]) return undefined;
  }
  const activations = new Map<number, number[]>();
  skillsByGate.get(gate)?.forEach(({ param, frameTime }) => {
    const id = param[1];
    if (!id || frameTime == null || frameTime < times[0]) return;
    const i = lowerBound(frame.length, (index) => times[index] >= frameTime);
    if (i === frame.length) return;
    const prev = Math.max(0, i - 1);
    const elapsed = times[i] - times[prev];
    const ratio = elapsed ? (frameTime - times[prev]) / elapsed : 0;
    const from = distances[prev * runners + gate];
    const meters = from + ratio * (distances[i * runners + gate] - from);
    const starts = activations.get(id) ?? [];
    starts.push(Math.max(0, Math.min(length, meters)));
    activations.set(id, starts);
  });
  return { finish, gate, distances, activations };
}

export async function loadPositionGroups(
  records: RaceRecord[],
  cancelled: () => boolean,
  progress: (processed: number) => void,
) {
  type Course = Omit<PositionGroup, 'samples'> & {
    byHorse: Map<string, PositionSample[]>;
  };
  const groups = new Map<string, Course>();
  const skipped = new Map<string, number>();
  let lastYield = performance.now();
  const readReplay = (record: RaceRecord) => {
    const instanceId = record.raceMetaInfo?.race_instance_id;
    const instance = UMDB.raceInstances[instanceId];
    const course =
      courseData[String(instance?.courseSet) as keyof typeof courseData];
    const length = course?.distance ?? instance?.distance;
    if (!length || length < 1 || !record.scenario) return undefined;
    const data = deserializeFromBase64(record.scenario.trim());
    const frames = readFrames(data);
    if (!frames) return undefined;
    const runners = data.horseResult.length;
    const key = `${instance.courseSet || `race-${instanceId}`}/${length}/${runners}`;
    const group: Course = groups.get(key) ?? {
      key,
      name: instance.name || `赛事 ${instanceId}`,
      length,
      runners,
      course,
      byHorse: new Map(),
    };
    return { data, frames, group };
  };
  const processRecord = (record: RaceRecord) => {
    if (!Array.isArray(record.horses)) return;
    let replay: ReturnType<typeof readReplay>;
    try {
      replay = readReplay(record);
    } catch {
      replay = undefined;
    }
    record.horses.forEach((horse) => {
      const horseKey = horse && statsHorseKey(horse);
      if (!horseKey) return;
      // A simplified result's rank is not a reliable replay gate.
      const gate = Number(horse.frame_order) - 1;
      if (replay && Number.isInteger(gate) && gate >= 0) {
        const { data, frames, group } = replay;
        const sample = positionSample(data, frames, gate, group.length);
        if (sample) {
          const samples = group.byHorse.get(horseKey) ?? [];
          samples.push(sample);
          group.byHorse.set(horseKey, samples);
          groups.set(group.key, group);
          return;
        }
      }
      skipped.set(horseKey, (skipped.get(horseKey) ?? 0) + 1);
    });
  };
  for (let i = 0; i < records.length; i += 1) {
    if (performance.now() - lastYield > 16) {
      progress(i);
      // Yield between replays so closing the dialog cancels large archives.
      // eslint-disable-next-line no-await-in-loop
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      lastYield = performance.now();
    }
    if (cancelled()) break;
    processRecord(records[i]);
  }
  return {
    forHorse: (horseKey: string, keepCourse?: string) => ({
      groups: Array.from(groups.values())
        .filter((g) => g.key === keepCourse || g.byHorse.has(horseKey))
        .map(({ byHorse, ...g }) => ({
          ...g,
          samples: byHorse.get(horseKey) ?? [],
        }))
        .sort((a, b) => b.samples.length - a.samples.length),
      skipped: skipped.get(horseKey) ?? 0,
    }),
  };
}

// Compare all runners at the instant this horse crosses the selected distance.
function rankAt(sample: PositionSample, meters: number, runners: number) {
  const { distances, gate } = sample;
  const size = distances.length / runners;
  const i = lowerBound(
    size,
    (index) => distances[index * runners + gate] >= meters,
  );
  if (i === 0 || i === size) return undefined;
  const prev = (i - 1) * runners;
  const from = distances[prev + gate];
  const ratio = (meters - from) / (distances[prev + runners + gate] - from);
  let rank = 1;
  for (let j = prev; j < prev + runners; j += 1) {
    const other =
      distances[j] + ratio * (distances[j + runners] - distances[j]);
    if (j !== prev + gate && other > meters) rank += 1;
  }
  return rank;
}

export function positionRows(
  { samples, runners, length }: PositionGroup,
  meters: number,
) {
  const rows = Array.from({ length: runners }, (_, i) => ({
    rank: i + 1,
    count: 0,
    finishes: Array<number>(runners).fill(0),
  }));
  samples.forEach((sample) => {
    const rank =
      meters === length ? sample.finish : rankAt(sample, meters, runners);
    if (!rank) return;
    const row = rows[rank - 1];
    row.count += 1;
    row.finishes[sample.finish - 1] += 1;
  });
  return rows;
}

export type LaterSkill = {
  skillId: number;
  first: number;
  last: number;
  count: number;
  atRank: number;
};

// A conservative filter for unobserved skills. Only rule out conditions that
// have expired on this course. Future order, gaps and blocking can still change.
export function hasRemainingWindow(
  skillId: number,
  group: PositionGroup,
  meters: number,
) {
  const { length, course } = group;
  if (meters >= length) return false;
  const phases = [0, length / 6, (length * 2) / 3, (length * 5) / 6, length];
  const corner = course?.corners.at(-1);
  const lastStraight = course?.straights.at(-1);
  const matches = (branch: string) => {
    let from = 0;
    let until = length;
    const terms = branch.split('&');
    return (
      terms.every((term) => {
        const match = /^(\w+)(==|!=|>=|<=)(\d+)$/.exec(term);
        if (!match) return true;
        const [, key, op, raw] = match;
        const value = Number(raw);
        if (key === 'remain_distance') {
          if (op === '>=' || op === '==')
            until = Math.min(until, length - value);
          if (op === '<=' || op === '==') from = Math.max(from, length - value);
        }
        if (key === 'distance_rate') {
          if (op === '<=') until = Math.min(until, (length * value) / 100);
          if (op === '>=') from = Math.max(from, (length * value) / 100);
        }
        if (key === 'phase' || key.startsWith('phase_')) {
          const start = phases[value];
          const end = phases[value + 1];
          if (op !== '<=') from = Math.max(from, start);
          if (op !== '>=') until = Math.min(until, end);
          if (key === 'phase_firsthalf_random')
            until = Math.min(until, (start + end) / 2);
          if (key === 'phase_firstquarter_random')
            until = Math.min(until, start + (end - start) / 4);
          if (key === 'phase_laterhalf_random')
            from = Math.max(from, (start + end) / 2);
        }
        if (!course) return true;
        if (key === 'distance_type' && op === '==')
          return value === course.distanceType;
        if (key === 'ground_type' && op === '==')
          return value === course.surface;
        if (key === 'course_distance' && op === '==') return value === length;
        if (key === 'is_finalcorner' && value === 0)
          until = Math.min(until, corner?.start ?? length);
        if (
          key === 'is_last_straight_onetime' ||
          (key === 'is_last_straight' && terms.length === 1)
        ) {
          until = Math.min(until, lastStraight?.start ?? 0);
        }
        return true;
      }) &&
      until > meters &&
      until >= from &&
      (!course ||
        terms.every((term) => {
          const overlaps = (start: number, end: number) =>
            end > meters && end > from && start <= until;
          if (
            /^(all_corner_random|corner_random|phase_corner_random)==/.test(
              term,
            ) ||
            term === 'corner!=0' ||
            /^corner==[1-4]$/.test(term)
          ) {
            return course.corners.some((c) =>
              overlaps(c.start, c.start + c.length),
            );
          }
          if (
            term === 'is_finalcorner_laterhalf==1' ||
            term === 'is_finalcorner_random==1'
          ) {
            return (
              corner &&
              overlaps(
                corner.start +
                  (term.includes('laterhalf') ? corner.length / 2 : 0),
                corner.start + corner.length,
              )
            );
          }
          if (
            term === 'is_last_straight==1' ||
            term === 'last_straight_random==1'
          )
            return (
              lastStraight && overlaps(lastStraight.start, lastStraight.end)
            );
          if (term === 'straight_random==1')
            return course.straights.some((s) => overlaps(s.start, s.end));
          if (
            term === 'up_slope_random==1' ||
            term === 'down_slope_random==1' ||
            term === 'slope==1' ||
            term === 'slope==2'
          ) {
            const up = term === 'up_slope_random==1' || term === 'slope==1';
            return course.slopes.some(
              (s) =>
                (up ? s.slope > 0 : s.slope < 0) &&
                overlaps(s.start, s.start + s.length),
            );
          }
          return true;
        }))
    );
  };
  return getSkillAlternatives(skillId).some(
    (a) => a.baseDuration >= 0 && a.condition?.split('@').some(matches),
  );
}

// A skill can start multiple times. Count a race once and keep the complete
// observed range of starts strictly after the chosen distance.
export function laterSkills(
  group: PositionGroup,
  meters: number,
  rank: number,
) {
  const skills = new Map<number, LaterSkill>();
  let total = 0;
  let atRank = 0;
  group.samples.forEach((sample) => {
    const position =
      meters === group.length
        ? sample.finish
        : rankAt(sample, meters, group.runners);
    if (!position) return;
    total += 1;
    if (position === rank) atRank += 1;
    sample.activations.forEach((starts, skillId) => {
      let counted = false;
      starts.forEach((start) => {
        if (start <= meters || start > group.length) return;
        const stat = skills.get(skillId) ?? {
          skillId,
          first: start,
          last: start,
          count: 0,
          atRank: 0,
        };
        stat.first = Math.min(start, stat.first);
        stat.last = Math.max(start, stat.last);
        if (!counted) {
          stat.count += 1;
          if (position === rank) stat.atRank += 1;
          counted = true;
        }
        skills.set(skillId, stat);
      });
    });
  });
  return { skills, total, atRank };
}
