import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Flame,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type { RaceMetaInfo } from 'types/gameTypes';
import {
  RaceSimulateEventData_SimulateEventType,
  type RaceSimulateEventData,
  type RaceSimulateData,
} from 'umdb/race_data_pb';
import {
  filterCharaSkills,
  filterCharaTargetedSkills,
  getExternalSkillTargetFrameOrders,
} from 'umdb/RaceDataUtils';
import { UMDB } from 'renderer/utils/umdb';
import { resolveRaceSkillDurationParam } from 'renderer/utils/skillConditionEvaluator';
import courseDataJson from '../../../assets/data/course_data.json';
import AssetIcon from './trainingHistory/AssetIcon';

type MetricKey = 'speed' | 'acceleration' | 'hp' | 'lane';
type RosterSortMode = 'rank' | 'gate';

type TelemetryHorseSnapshot = {
  frameOrder: number;
  distance: number;
  lanePosition: number;
  speed: number;
  acceleration: number;
  hp: number;
  blockFrontHorseIndex: number;
  temptationMode: number;
};

type TelemetrySnapshot = {
  time: number;
  horses: TelemetryHorseSnapshot[];
};

type RaceTelemetryOverviewProps = {
  displayNames: Record<number, string>;
  raceData: RaceSimulateData;
  raceMetaInfo?: RaceMetaInfo;
  umdb: typeof UMDB;
  courseDistance?: number;
  iconPathByFrameOrder: Record<number, string | undefined>;
};

type CourseDataEntry = {
  distance?: number;
  turn?: number;
  courseSetStatus?: number[];
  surface?: number;
  raceTrackId?: number;
  corners?: Array<{
    start: number;
    length: number;
  }>;
  straights?: Array<{
    start: number;
    end: number;
  }>;
  slopes?: Array<{
    start: number;
    length: number;
    slope: number;
  }>;
};

type BackgroundBandSegment = {
  key: string;
  startDistance: number;
  endDistance: number;
  label: string;
  fill: string;
  stroke: string;
  text: string;
};

type SkillLaneKind = 'activated' | 'targeted' | 'race-event' | 'finish';

type SkillLaneRow = {
  key: string;
  skillId?: number;
  time: number;
  name: string;
  durationLabel: string;
  isPermanent: boolean;
  inferredFromSkillData: boolean;
  baseDurations: number[];
  durationSeconds: number;
  displayDurationSeconds: number;
  kind: SkillLaneKind;
  isRangeKnown: boolean;
  sourceName?: string;
};

const chartWidth = 1120;
const chartHeight = 368;
const plotTop = 26;
const plotBottom = 258;
const chartPadding = { top: plotTop, right: 70, bottom: 110, left: 60 };
const skillTimelineWidth = chartWidth - chartPadding.left - chartPadding.right;
const minimumSkillBarWidthPx = 68;
const minimumSkillGapPx = 4;
const chartLeftRatio = (chartPadding.left / chartWidth) * 100;
const chartRightRatio = (chartPadding.right / chartWidth) * 100;
const raceTrackLeftPercent = 7;
const raceTrackOverflowLeftWidthPercent = 10;
const raceTrackPixelsPerMeter = 32;
const finishAreaLeftPercent = 91;
const finishAreaWidthPercent = 9;
const raceTrackOverflowRightPercent = finishAreaLeftPercent;
const raceTrackZeroPercent =
  raceTrackLeftPercent + raceTrackOverflowLeftWidthPercent;
const raceTrackMainUsableWidthPercent =
  raceTrackOverflowRightPercent - raceTrackZeroPercent;
const playbackSpeedStorageKey = 'raceTelemetryOverview.playSpeed';
const courseData = courseDataJson as Record<string, CourseDataEntry>;

function getOrderIconPath(rank: number | string | undefined) {
  const numericRank = Number(rank);
  if (!Number.isFinite(numericRank) || numericRank < 1) return undefined;
  return `order/utx_txt_order_s_${String(numericRank - 1).padStart(2, '0')}.png`;
}

function getSkillLaneClassName(kind: SkillLaneKind, activeNow: boolean) {
  if (kind === 'targeted') {
    return activeNow
      ? 'bg-rose-600 ring-1 ring-rose-300 shadow-sm'
      : 'bg-orange-600/85 hover:bg-orange-600';
  }
  if (kind === 'race-event') {
    return activeNow
      ? 'bg-teal-600 ring-1 ring-teal-300 shadow-sm'
      : 'bg-teal-700/80 hover:bg-teal-700';
  }
  if (kind === 'finish') {
    return 'bg-red-600';
  }
  return activeNow
    ? 'bg-violet-600 ring-1 ring-violet-300 shadow-sm'
    : 'bg-slate-600/85 hover:bg-slate-700';
}

function getSkillLaneColor(kind: SkillLaneKind, activeNow: boolean) {
  if (kind === 'targeted') return activeNow ? '#e11d48' : '#ea580c';
  if (kind === 'race-event') return activeNow ? '#0d9488' : '#0f766e';
  if (kind === 'finish') return '#dc2626';
  return activeNow ? '#7c3aed' : '#475569';
}

function getSkillLaneDisplayName(skill: SkillLaneRow) {
  if (skill.kind === 'targeted') return `被${skill.name}`;
  if (skill.kind === 'finish') return '完赛';
  return skill.name;
}

const metricMeta: Record<
  MetricKey,
  {
    label: string;
    unit: string;
    color: string;
    getValue: (horse: TelemetryHorseSnapshot) => number;
    formatter: (value: number) => string;
  }
> = {
  speed: {
    label: '速度',
    unit: 'm/s',
    color: '#0f766e',
    getValue: (horse) => horse.speed,
    formatter: (value) => value.toFixed(1),
  },
  acceleration: {
    label: '加速度',
    unit: 'm/s²',
    color: '#7c3aed',
    getValue: (horse) => horse.acceleration,
    formatter: (value) => value.toFixed(2),
  },
  hp: {
    label: '体力',
    unit: 'HP',
    color: '#be123c',
    getValue: (horse) => horse.hp,
    formatter: (value) => value.toFixed(0),
  },
  lane: {
    label: '横移',
    unit: '',
    color: '#1d4ed8',
    getValue: (horse) => horse.lanePosition,
    formatter: (value) => value.toFixed(0),
  },
};

const palette = [
  '#e11d48',
  '#2563eb',
  '#059669',
  '#d97706',
  '#db2777',
  '#7c3aed',
  '#0891b2',
  '#ea580c',
  '#0f766e',
  '#4f46e5',
  '#dc2626',
  '#16a34a',
];

const otherRaceEventLabels = new Map([
  [RaceSimulateEventData_SimulateEventType.COMPETE_TOP, '位置争取'],
  [RaceSimulateEventData_SimulateEventType.COMPETE_FIGHT, '追比'],
  [RaceSimulateEventData_SimulateEventType.RELEASE_CONSERVE_POWER, '脚色十分'],
  [
    RaceSimulateEventData_SimulateEventType.STAMINA_LIMIT_BREAK_BUFF,
    '比拼耐力',
  ],
  [RaceSimulateEventData_SimulateEventType.COMPETE_BEFORE_SPURT, '取位调整'],
  [RaceSimulateEventData_SimulateEventType.STAMINA_KEEP, '耐力保存'],
  [RaceSimulateEventData_SimulateEventType.SECURE_LEAD, '确保领先'],
]);

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function resolveValidFinishTime(raw: number | undefined): number | null {
  return raw != null && Number.isFinite(raw) && raw > 0 ? raw : null;
}

function courseBandLabelFits(label: string, widthPx: number) {
  return widthPx >= label.length * 10 + 8;
}

function buildHorseName(fullName: string, frameOrder: number) {
  const compact = fullName
    .replace(/^\[[^\]]+\]/, '')
    .trim()
    .replace(/^-/, '')
    .trim();
  return compact || `${frameOrder + 1} 号`;
}

function formatSkillDuration(durationParam: number | undefined) {
  if (durationParam == null) return '-';
  if (durationParam === -1) return '永久';

  const seconds = durationParam / 10000;
  const rounded = Math.round(seconds * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}秒` : `${rounded.toFixed(1)}秒`;
}

function resolveCourseData(
  umdb: typeof UMDB,
  raceInstanceId: number | undefined,
) {
  if (raceInstanceId == null) return undefined;
  const courseSet = umdb.raceInstances[raceInstanceId]?.courseSet;
  if (courseSet == null) return undefined;
  return courseData[String(courseSet)];
}

function trimLeadingUniformFrames(frameValues: number[][], tolerance: number) {
  const firstDivergedIndex = frameValues.findIndex((values) => {
    if (values.length <= 1) return false;
    const min = Math.min(...values);
    const max = Math.max(...values);
    return max - min > tolerance;
  });
  if (firstDivergedIndex <= 0) return frameValues;
  return frameValues.slice(firstDivergedIndex);
}

function buildSpeedAxisTicks(min: number, max: number) {
  if (max <= min) return [min];
  const splitValue = max / 2;
  const ticks = new Set<number>();
  const upperStep = Math.max(1, Math.round((max - splitValue) / 5));
  for (let tick = splitValue; tick <= max; tick += upperStep) {
    ticks.add(Number(tick.toFixed(1)));
  }
  ticks.add(Number(max.toFixed(1)));
  return [...ticks]
    .filter((tick) => tick >= min && tick <= max)
    .sort((left, right) => left - right);
}

function buildAccelerationAxisTicks(min: number, max: number) {
  if (max <= min) return [min];
  const splitValue = min + ((max - min) * 2) / 3;
  const ticks = new Set<number>();
  const lowerStep = Math.max(
    0.05,
    Number(((splitValue - min || 0.3) / 5).toFixed(2)),
  );
  const upperStep = Math.max(
    0.15,
    Number(((max - splitValue || 0.9) / 3).toFixed(2)),
  );
  for (let tick = min; tick <= splitValue; tick += lowerStep) {
    ticks.add(Number(tick.toFixed(2)));
  }
  ticks.add(Number(splitValue.toFixed(2)));
  for (let tick = splitValue + upperStep; tick <= max; tick += upperStep) {
    ticks.add(Number(tick.toFixed(2)));
  }
  ticks.add(Number(max.toFixed(2)));
  return [...ticks]
    .filter((tick) => tick >= min && tick <= max)
    .sort((left, right) => left - right);
}

function readCachedPlaybackSpeed() {
  if (typeof window === 'undefined') return 1;
  const raw = window.localStorage.getItem(playbackSpeedStorageKey);
  const parsed = raw == null ? Number.NaN : Number(raw);
  return [1, 2, 4, 8].includes(parsed) ? parsed : 1;
}

function metricPaddingFor(metric: MetricKey, span: number) {
  let minPad = 0.6;
  if (metric === 'hp') minPad = 24;
  else if (metric === 'lane') minPad = 18;
  else if (metric === 'acceleration') minPad = 0.12;
  return Math.max(span * 0.05, minPad);
}

function trackSurfaceStyle(surface?: number) {
  if (surface === 1) {
    return {
      surfaceClass:
        'border-emerald-200/90 bg-[linear-gradient(180deg,_#ecfdf5_0%,_#f0fdf4_50%,_#e6f7ed_100%)]',
      gridLineClass: 'border-emerald-700/15',
    };
  }
  if (surface === 2) {
    return {
      surfaceClass:
        'border-amber-200/90 bg-[linear-gradient(180deg,_#fffbeb_0%,_#fef7ec_50%,_#fdeed9_100%)]',
      gridLineClass: 'border-amber-800/15',
    };
  }
  return {
    surfaceClass:
      'border-slate-200 bg-[linear-gradient(180deg,_#eff6ff_0%,_#f8fafc_48%,_#f1f5f9_100%)]',
    gridLineClass: 'border-slate-400/20',
  };
}

function liveSkillPillClass(kind: SkillLaneKind) {
  if (kind === 'targeted') return 'bg-rose-600';
  if (kind === 'race-event') return 'bg-teal-600';
  return 'bg-violet-600';
}

function hpBarClass(ratio: number) {
  if (ratio >= 0.45) return 'bg-emerald-500';
  if (ratio >= 0.2) return 'bg-amber-500';
  return 'bg-rose-600';
}

export default function RaceTelemetryOverview({
  displayNames,
  raceData,
  raceMetaInfo,
  umdb,
  courseDistance,
  iconPathByFrameOrder,
}: RaceTelemetryOverviewProps) {
  const frames = useMemo(() => raceData.frame ?? [], [raceData.frame]);
  const horseCount = raceData.horseResult.length;
  const maxTime = frames.length > 0 ? (frames[frames.length - 1].time ?? 0) : 0;
  const inferredDistance =
    courseDistance ??
    frames.reduce(
      (maxDistance, frame) =>
        Math.max(
          maxDistance,
          ...frame.horseFrame.map((horseFrame) => horseFrame.distance ?? 0),
        ),
      0,
    );

  const defaultSelectedHorse = useMemo(() => {
    const winnerIndex = raceData.horseResult.findIndex(
      (result) => (result.finishOrder ?? Number.MAX_SAFE_INTEGER) === 0,
    );
    return winnerIndex >= 0 ? winnerIndex : 0;
  }, [raceData.horseResult]);

  const [selectedHorse, setSelectedHorse] = useState(defaultSelectedHorse);
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>('speed');
  const [rosterSort, setRosterSort] = useState<RosterSortMode>('rank');
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(() => readCachedPlaybackSpeed());
  const [showPermanentSkills, setShowPermanentSkills] = useState(false);
  const [visibleRaceTrackFrameOrders, setVisibleRaceTrackFrameOrders] =
    useState<Set<number> | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverLeftRatio, setHoverLeftRatio] = useState<number | null>(null);
  const [raceTrackViewportWidthPx, setRaceTrackViewportWidthPx] = useState(960);
  const [transportBarHeight, setTransportBarHeight] = useState(72);

  const animationRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const playbackStopTimeRef = useRef<number>(maxTime);
  const raceTrackContainerRef = useRef<HTMLDivElement | null>(null);
  const transportBarRef = useRef<HTMLElement | null>(null);
  const permanentMenuRef = useRef<HTMLDivElement | null>(null);
  const chartDraggingRef = useRef(false);

  const selectedHorseFinishTime = resolveValidFinishTime(
    raceData.horseResult[selectedHorse]?.finishTimeRaw,
  );
  const defaultStopTime =
    selectedHorseFinishTime != null
      ? Math.min(selectedHorseFinishTime, maxTime)
      : maxTime;
  const course = useMemo(
    () => resolveCourseData(umdb, raceMetaInfo?.race_instance_id),
    [raceMetaInfo?.race_instance_id, umdb],
  );
  const trackDistance = course?.distance ?? inferredDistance;

  useEffect(() => {
    setSelectedHorse(defaultSelectedHorse);
  }, [defaultSelectedHorse]);

  useEffect(() => {
    setCurrentTime(0);
    setIsPlaying(false);
    setHoverTime(null);
    setHoverLeftRatio(null);
    setShowPermanentSkills(false);
    setVisibleRaceTrackFrameOrders(null);
  }, [raceData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(playbackSpeedStorageKey, String(playSpeed));
  }, [playSpeed]);

  useEffect(() => {
    setCurrentTime((time) => clamp(time, 0, maxTime));
  }, [maxTime]);

  useEffect(() => {
    const element = transportBarRef.current;
    if (!element) return undefined;
    const updateHeight = () => {
      const next = Math.round(element.getBoundingClientRect().height);
      if (next > 0) setTransportBarHeight(next);
    };
    updateHeight();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateHeight);
      return () => window.removeEventListener('resize', updateHeight);
    }
    const observer = new ResizeObserver(() => updateHeight());
    observer.observe(element);
    return () => observer.disconnect();
  }, [frames.length]);

  useEffect(() => {
    if (!showPermanentSkills) return undefined;
    const onMouseDown = (event: MouseEvent) => {
      if (!permanentMenuRef.current?.contains(event.target as Node)) {
        setShowPermanentSkills(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowPermanentSkills(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showPermanentSkills]);

  useEffect(() => {
    const element = raceTrackContainerRef.current;
    if (!element) return undefined;
    const updateWidth = () => {
      setRaceTrackViewportWidthPx(element.clientWidth || 960);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }
    const observer = new ResizeObserver(() => updateWidth());
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const initialHpByFrameOrder = useMemo(() => {
    const first = frames[0];
    return new Map(
      (first?.horseFrame ?? []).map((hf, idx) => [
        idx,
        Math.max(1, hf.hp ?? 1),
      ]),
    );
  }, [frames]);

  const frameAccelerations = useMemo(() => {
    return frames.map((frame, frameIndex) =>
      frame.horseFrame.map((horseFrame, frameOrder) => {
        if (frames.length <= 1) return 0;
        const previousIndex = Math.max(frameIndex - 1, 0);
        const nextIndex = Math.min(frameIndex + 1, frames.length - 1);
        const previousFrame = frames[previousIndex];
        const nextFrame = frames[nextIndex];
        const previousTime = previousFrame.time ?? 0;
        const nextTime = nextFrame.time ?? previousTime;
        const deltaTime = nextTime - previousTime;
        if (deltaTime <= 0) return 0;
        const previousSpeed =
          (previousFrame.horseFrame[frameOrder]?.speed ??
            horseFrame.speed ??
            0) / 100;
        const nextSpeed =
          (nextFrame.horseFrame[frameOrder]?.speed ?? horseFrame.speed ?? 0) /
          100;
        return (nextSpeed - previousSpeed) / deltaTime;
      }),
    );
  }, [frames]);

  useEffect(() => {
    if (!isPlaying || maxTime <= 0) {
      if (animationRef.current != null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      lastTimeRef.current = null;
      return undefined;
    }

    const step = (timestamp: number) => {
      if (lastTimeRef.current == null) {
        lastTimeRef.current = timestamp;
      }
      const elapsed = timestamp - lastTimeRef.current;
      lastTimeRef.current = timestamp;

      setCurrentTime((time) => {
        const next = time + (elapsed / 1000) * playSpeed;
        const stopTime = Math.min(playbackStopTimeRef.current, maxTime);
        if (next >= stopTime) {
          setIsPlaying(false);
          return stopTime;
        }
        return next;
      });

      animationRef.current = requestAnimationFrame(step);
    };

    animationRef.current = requestAnimationFrame(step);
    return () => {
      if (animationRef.current != null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      lastTimeRef.current = null;
    };
  }, [isPlaying, maxTime, playSpeed]);

  const getInterpolatedSnapshot = useMemo(() => {
    if (frames.length === 0) {
      return (): TelemetrySnapshot => ({
        time: 0,
        horses: [],
      });
    }

    return (time: number): TelemetrySnapshot => {
      const clampedTime = clamp(time, 0, maxTime);
      let previousIndex = 0;
      while (
        previousIndex < frames.length - 1 &&
        (frames[previousIndex + 1].time ?? 0) < clampedTime
      ) {
        previousIndex += 1;
      }
      const nextIndex = Math.min(previousIndex + 1, frames.length - 1);
      const previousFrame = frames[previousIndex];
      const nextFrame = frames[nextIndex];
      const previousTime = previousFrame.time ?? 0;
      const nextTime = nextFrame.time ?? previousTime;
      const ratio =
        nextTime === previousTime
          ? 0
          : (clampedTime - previousTime) / (nextTime - previousTime);
      const discreteFrame =
        clampedTime - previousTime <= nextTime - clampedTime
          ? previousFrame
          : nextFrame;

      return {
        time: clampedTime,
        horses: previousFrame.horseFrame.map((horseFrame, frameOrder) => {
          const nextHorseFrame = nextFrame.horseFrame[frameOrder];
          const discreteHorseFrame = discreteFrame.horseFrame[frameOrder];
          const interpolate = (
            from: number | undefined,
            to: number | undefined,
          ) => (from ?? 0) + ((to ?? from ?? 0) - (from ?? 0)) * ratio;

          return {
            frameOrder,
            distance: interpolate(
              horseFrame.distance,
              nextHorseFrame?.distance,
            ),
            lanePosition: interpolate(
              horseFrame.lanePosition,
              nextHorseFrame?.lanePosition,
            ),
            speed: interpolate(horseFrame.speed, nextHorseFrame?.speed) / 100,
            acceleration: interpolate(
              frameAccelerations[previousIndex]?.[frameOrder],
              frameAccelerations[nextIndex]?.[frameOrder],
            ),
            hp: interpolate(horseFrame.hp, nextHorseFrame?.hp),
            blockFrontHorseIndex:
              discreteHorseFrame?.blockFrontHorseIndex ?? -1,
            temptationMode: discreteHorseFrame?.temptationMode ?? 0,
          };
        }),
      };
    };
  }, [frameAccelerations, frames, maxTime]);

  const currentSnapshot = useMemo(
    () => getInterpolatedSnapshot(currentTime),
    [currentTime, getInterpolatedSnapshot],
  );
  const hoveredSnapshot = useMemo(
    () => (hoverTime == null ? null : getInterpolatedSnapshot(hoverTime)),
    [getInterpolatedSnapshot, hoverTime],
  );

  const activeSkills = useMemo(
    () =>
      filterCharaSkills(raceData, selectedHorse).sort(
        (left, right) => (left.frameTime ?? 0) - (right.frameTime ?? 0),
      ),
    [raceData, selectedHorse],
  );

  const targetedSkills = useMemo(
    () =>
      filterCharaTargetedSkills(raceData, selectedHorse).sort(
        (left, right) => (left.frameTime ?? 0) - (right.frameTime ?? 0),
      ),
    [raceData, selectedHorse],
  );

  const activeOtherRaceEvents = useMemo(
    () =>
      raceData.event
        .map((wrapper) => wrapper.event)
        .filter(
          (event) =>
            event != null &&
            otherRaceEventLabels.has(event.type!) &&
            event.param[0] === selectedHorse,
        )
        .sort(
          (left, right) => (left?.frameTime ?? 0) - (right?.frameTime ?? 0),
        ),
    [raceData.event, selectedHorse],
  );

  const selectedHorseFinishRow = useMemo(() => {
    const finishTime = resolveValidFinishTime(
      raceData.horseResult[selectedHorse]?.finishTimeRaw,
    );
    if (finishTime == null) return null;
    return {
      key: `finish-${selectedHorse}-${finishTime}`,
      time: finishTime,
      name: '完赛',
      durationLabel: `${finishTime.toFixed(2)}s`,
      isPermanent: false,
      inferredFromSkillData: false,
      baseDurations: [],
      durationSeconds: 0.6,
      displayDurationSeconds: 0.6,
      kind: 'finish' as const,
      isRangeKnown: false,
    };
  }, [raceData.horseResult, selectedHorse]);

  const metricRange = useMemo(() => {
    const speedFrameValues = frames.map((frame) =>
      frame.horseFrame.map((horseFrame) => (horseFrame.speed ?? 0) / 100),
    );
    const trimmedSpeedFrameValues =
      selectedMetric === 'speed'
        ? trimLeadingUniformFrames(speedFrameValues, 0.0001)
        : speedFrameValues;
    const trimmedAccelerationFrameValues =
      selectedMetric === 'acceleration'
        ? trimLeadingUniformFrames(frameAccelerations, 0.0001)
        : frameAccelerations;
    let targetValues: number[];
    if (selectedMetric === 'speed') {
      targetValues = trimmedSpeedFrameValues.flatMap((values) => values);
    } else if (selectedMetric === 'acceleration') {
      targetValues = trimmedAccelerationFrameValues.flatMap((values) => values);
    } else {
      targetValues = frames.flatMap((frame) =>
        frame.horseFrame.map((horseFrame) => {
          if (selectedMetric === 'hp') return horseFrame.hp ?? 0;
          return horseFrame.lanePosition ?? 0;
        }),
      );
    }
    const min = targetValues.length > 0 ? Math.min(...targetValues) : 0;
    const max = targetValues.length > 0 ? Math.max(...targetValues) : 1;
    const padding = metricPaddingFor(selectedMetric, max - min);
    return {
      min:
        selectedMetric === 'speed' ? Math.max(0, min - padding) : min - padding,
      max: max + padding,
    };
  }, [frameAccelerations, frames, selectedMetric]);

  const getX = useCallback(
    (time: number) => {
      const usableWidth = chartWidth - chartPadding.left - chartPadding.right;
      return chartPadding.left + (time / Math.max(maxTime, 1)) * usableWidth;
    },
    [maxTime],
  );

  const getY = useCallback(
    (value: number) => {
      const usableHeight = plotBottom - plotTop;
      let ratio =
        (value - metricRange.min) /
        Math.max(metricRange.max - metricRange.min, 1);

      if (selectedMetric === 'speed' && metricRange.max > metricRange.min) {
        const splitValue = metricRange.max / 2;
        const lowerSpan = Math.max(splitValue - metricRange.min, 0.0001);
        const upperSpan = Math.max(metricRange.max - splitValue, 0.0001);
        const lowerHeightRatio = 0.18;
        ratio =
          value <= splitValue
            ? ((value - metricRange.min) / lowerSpan) * lowerHeightRatio
            : lowerHeightRatio +
              ((value - splitValue) / upperSpan) * (1 - lowerHeightRatio);
      }

      if (
        selectedMetric === 'acceleration' &&
        metricRange.max > metricRange.min
      ) {
        const splitValue =
          metricRange.min + ((metricRange.max - metricRange.min) * 2) / 3;
        const lowerSpan = Math.max(splitValue - metricRange.min, 0.0001);
        const upperSpan = Math.max(metricRange.max - splitValue, 0.0001);
        const lowerHeightRatio = 0.82;
        ratio =
          value <= splitValue
            ? ((value - metricRange.min) / lowerSpan) * lowerHeightRatio
            : lowerHeightRatio +
              ((value - splitValue) / upperSpan) * (1 - lowerHeightRatio);
      }

      ratio = clamp(ratio, 0, 1);
      return plotBottom - ratio * usableHeight;
    },
    [metricRange.max, metricRange.min, selectedMetric],
  );

  const yAxisTicks = useMemo(() => {
    if (selectedMetric === 'speed') {
      const ticks = buildSpeedAxisTicks(metricRange.min, metricRange.max);
      return ticks.length > 0 ? ticks : [0, 5, 10];
    }
    if (selectedMetric === 'acceleration') {
      const ticks = buildAccelerationAxisTicks(
        metricRange.min,
        metricRange.max,
      );
      return ticks.length > 0 ? ticks : [metricRange.min, metricRange.max];
    }
    return [0, 0.25, 0.5, 0.75, 1].map(
      (ratio) => metricRange.min + (metricRange.max - metricRange.min) * ratio,
    );
  }, [metricRange.max, metricRange.min, selectedMetric]);

  const linePaths = useMemo(() => {
    const metric = metricMeta[selectedMetric];
    return Array.from({ length: horseCount }, (_, frameOrder) => {
      const path = frames
        .map((frame, index) => {
          const horseFrame = frame.horseFrame[frameOrder];
          const x = getX(frame.time ?? 0);
          const value = metric.getValue({
            frameOrder,
            distance: horseFrame?.distance ?? 0,
            lanePosition: horseFrame?.lanePosition ?? 0,
            speed: (horseFrame?.speed ?? 0) / 100,
            acceleration: frameAccelerations[index]?.[frameOrder] ?? 0,
            hp: horseFrame?.hp ?? 0,
            blockFrontHorseIndex: horseFrame?.blockFrontHorseIndex ?? -1,
            temptationMode: horseFrame?.temptationMode ?? 0,
          });
          const y = getY(value);
          return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
        })
        .join(' ');

      return {
        frameOrder,
        color: palette[frameOrder % palette.length],
        name: buildHorseName(displayNames[frameOrder] ?? '', frameOrder),
        path,
      };
    });
  }, [
    displayNames,
    frameAccelerations,
    frames,
    getX,
    getY,
    horseCount,
    selectedMetric,
  ]);

  const selectedHorseDistanceTimeline = useMemo(
    () =>
      frames.map((frame) => ({
        time: frame.time ?? 0,
        distance: frame.horseFrame[selectedHorse]?.distance ?? 0,
      })),
    [frames, selectedHorse],
  );

  const distanceToTime = useMemo(() => {
    return (targetDistance: number) => {
      if (selectedHorseDistanceTimeline.length === 0) return 0;
      const clampedDistance = clamp(targetDistance, 0, inferredDistance);
      const firstPoint = selectedHorseDistanceTimeline[0];
      if (clampedDistance <= firstPoint.distance) return firstPoint.time;

      for (
        let index = 0;
        index < selectedHorseDistanceTimeline.length - 1;
        index += 1
      ) {
        const currentPoint = selectedHorseDistanceTimeline[index];
        const nextPoint = selectedHorseDistanceTimeline[index + 1];
        if (clampedDistance <= nextPoint.distance) {
          const distanceSpan = nextPoint.distance - currentPoint.distance;
          if (distanceSpan <= 0) return nextPoint.time;
          const ratio =
            (clampedDistance - currentPoint.distance) /
            Math.max(distanceSpan, 0.0001);
          return (
            currentPoint.time + (nextPoint.time - currentPoint.time) * ratio
          );
        }
      }

      return selectedHorseDistanceTimeline[
        selectedHorseDistanceTimeline.length - 1
      ].time;
    };
  }, [inferredDistance, selectedHorseDistanceTimeline]);

  const stageSegments = useMemo<BackgroundBandSegment[]>(() => {
    const distance = trackDistance;
    return [
      {
        key: 'phase-opening',
        startDistance: 0,
        endDistance: distance / 6,
        label: '序盘',
        fill: 'rgba(125, 211, 252, 0.24)',
        stroke: 'rgba(14, 165, 233, 0.36)',
        text: '#0c4a6e',
      },
      {
        key: 'phase-mid',
        startDistance: distance / 6,
        endDistance: (distance * 2) / 3,
        label: '中盘',
        fill: 'rgba(196, 181, 253, 0.22)',
        stroke: 'rgba(139, 92, 246, 0.34)',
        text: '#3b0764',
      },
      {
        key: 'phase-late-1',
        startDistance: (distance * 2) / 3,
        endDistance: (distance * 5) / 6,
        label: '末盘前半',
        fill: 'rgba(253, 230, 138, 0.3)',
        stroke: 'rgba(245, 158, 11, 0.38)',
        text: '#78350f',
      },
      {
        key: 'phase-late-2',
        startDistance: (distance * 5) / 6,
        endDistance: distance,
        label: '末盘后半',
        fill: 'rgba(252, 165, 165, 0.28)',
        stroke: 'rgba(239, 68, 68, 0.36)',
        text: '#7f1d1d',
      },
    ].filter((segment) => segment.endDistance > segment.startDistance);
  }, [trackDistance]);

  const trackTypeSegments = useMemo<BackgroundBandSegment[]>(() => {
    const straights = (course?.straights ?? []).map((straight, index) => ({
      key: `straight-${index}`,
      startDistance: straight.start,
      endDistance: straight.end,
      label:
        index === (course?.straights?.length ?? 0) - 1
          ? '最终直线'
          : `直线 ${index + 1}`,
      fill: 'rgba(186, 230, 253, 0.24)',
      stroke: 'rgba(2, 132, 199, 0.32)',
      text: '#0c4a6e',
    }));
    const corners = (course?.corners ?? []).map((corner, index) => ({
      key: `corner-${index}`,
      startDistance: corner.start,
      endDistance: corner.start + corner.length,
      label: `弯道 ${index + 1}`,
      fill: 'rgba(254, 215, 170, 0.28)',
      stroke: 'rgba(234, 88, 12, 0.32)',
      text: '#7c2d12',
    }));
    return [...straights, ...corners].filter(
      (segment) => segment.endDistance > segment.startDistance,
    );
  }, [course]);

  const slopeSegments = useMemo<BackgroundBandSegment[]>(() => {
    return (course?.slopes ?? [])
      .filter((slope) => slope.length > 0 && slope.slope !== 0)
      .map((slope, index) => ({
        key: `slope-${index}`,
        startDistance: slope.start,
        endDistance: slope.start + slope.length,
        label: slope.slope > 0 ? `↗ 上坡` : `↘ 下坡`,
        fill:
          slope.slope > 0
            ? 'rgba(251, 191, 36, 0.25)'
            : 'rgba(74, 222, 128, 0.24)',
        stroke:
          slope.slope > 0
            ? 'rgba(217, 119, 6, 0.38)'
            : 'rgba(22, 163, 74, 0.36)',
        text: slope.slope > 0 ? '#78350f' : '#14532d',
      }));
  }, [course]);

  const hoverDisplaySnapshot = hoveredSnapshot ?? currentSnapshot;
  const selectedHorseTelemetry =
    currentSnapshot.horses.find(
      (horse) => horse.frameOrder === selectedHorse,
    ) ?? null;
  const selectedHorseName = buildHorseName(
    displayNames[selectedHorse] ?? '',
    selectedHorse,
  );

  const currentCourseSectionText = useMemo(() => {
    const distance = selectedHorseTelemetry?.distance ?? 0;
    const findLabel = (segments: BackgroundBandSegment[]) =>
      segments.find(
        (seg) =>
          distance >= seg.startDistance &&
          (distance < seg.endDistance ||
            (distance >= trackDistance && seg.endDistance >= trackDistance)),
      )?.label;
    return [
      findLabel(stageSegments),
      findLabel(trackTypeSegments),
      findLabel(slopeSegments),
    ]
      .filter(Boolean)
      .join(' · ');
  }, [
    selectedHorseTelemetry?.distance,
    slopeSegments,
    stageSegments,
    trackDistance,
    trackTypeSegments,
  ]);

  const timeFromChartClientX = useCallback(
    (svgElement: SVGSVGElement, clientX: number) => {
      const rect = svgElement.getBoundingClientRect();
      if (rect.width <= 0) return { time: 0, ratio: 0 };
      const relativeX = clamp(clientX - rect.left, 0, rect.width);
      const svgX = (relativeX / rect.width) * chartWidth;
      const usableWidth = chartWidth - chartPadding.left - chartPadding.right;
      const time = clamp(
        ((svgX - chartPadding.left) / Math.max(usableWidth, 1)) *
          Math.max(maxTime, 1),
        0,
        maxTime,
      );
      return { time, ratio: relativeX / rect.width };
    },
    [maxTime],
  );

  const handleChartPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== 'mouse' && !chartDraggingRef.current) return;
    const { time, ratio } = timeFromChartClientX(
      event.currentTarget,
      event.clientX,
    );
    setHoverTime(time);
    setHoverLeftRatio(ratio);
    if (chartDraggingRef.current) {
      setIsPlaying(false);
      setCurrentTime(time);
    }
  };

  const handleChartPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const { time, ratio } = timeFromChartClientX(
      event.currentTarget,
      event.clientX,
    );
    setIsPlaying(false);
    setCurrentTime(time);
    if (event.pointerType === 'mouse') {
      chartDraggingRef.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setHoverTime(time);
      setHoverLeftRatio(ratio);
    }
  };

  const handleChartPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    chartDraggingRef.current = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleChartPointerLeave = () => {
    chartDraggingRef.current = false;
    setHoverTime(null);
    setHoverLeftRatio(null);
  };

  const jumpToNextFrame = useCallback(() => {
    const nextFrame =
      frames.find((frame) => (frame.time ?? 0) > currentTime + 0.0001) ??
      frames[frames.length - 1];
    if (!nextFrame) return;
    setIsPlaying(false);
    setCurrentTime(nextFrame.time ?? maxTime);
  }, [currentTime, frames, maxTime]);

  const jumpToPreviousFrame = useCallback(() => {
    const previousFrame =
      [...frames]
        .reverse()
        .find((frame) => (frame.time ?? 0) < currentTime - 0.0001) ?? frames[0];
    if (!previousFrame) return;
    setIsPlaying(false);
    setCurrentTime(previousFrame.time ?? 0);
  }, [currentTime, frames]);

  const togglePlayback = useCallback(() => {
    setIsPlaying((playing) => {
      if (playing) return false;
      const atRaceEnd = currentTime >= maxTime - 0.0001;
      const atHorseFinish =
        selectedHorseFinishTime != null &&
        Math.abs(currentTime - defaultStopTime) <= 0.0001;
      if (atRaceEnd || atHorseFinish) {
        playbackStopTimeRef.current = defaultStopTime;
        setCurrentTime(0);
      } else if (currentTime > defaultStopTime + 0.0001) {
        playbackStopTimeRef.current = maxTime;
      } else {
        playbackStopTimeRef.current = defaultStopTime;
      }
      return true;
    });
  }, [currentTime, defaultStopTime, maxTime, selectedHorseFinishTime]);

  const selectHorse = useCallback(
    (frameOrder: number) => {
      setSelectedHorse(frameOrder);
      setVisibleRaceTrackFrameOrders((previous) => {
        if (previous == null) return previous;
        if (previous.size === 1 && previous.has(selectedHorse)) {
          return new Set([frameOrder]);
        }
        if (!previous.has(frameOrder)) {
          const next = new Set(previous);
          next.add(frameOrder);
          return next;
        }
        return previous;
      });
    },
    [selectedHorse],
  );

  const currentRanks = useMemo(() => {
    return [...currentSnapshot.horses]
      .sort((left, right) => right.distance - left.distance)
      .map((horse, index) => ({
        ...horse,
        liveRank: index + 1,
      }));
  }, [currentSnapshot.horses]);

  const liveRankByFrameOrder = useMemo(
    () =>
      new Map(currentRanks.map((horse) => [horse.frameOrder, horse.liveRank])),
    [currentRanks],
  );

  const horseSnapshotByFrameOrder = useMemo(
    () =>
      new Map(currentSnapshot.horses.map((horse) => [horse.frameOrder, horse])),
    [currentSnapshot.horses],
  );

  const rosterRows = useMemo(() => {
    const base = raceData.horseResult.map((_, frameOrder) => ({
      frameOrder,
      name: buildHorseName(displayNames[frameOrder] ?? '', frameOrder),
      color: palette[frameOrder % palette.length],
      liveRank: liveRankByFrameOrder.get(frameOrder) ?? frameOrder + 1,
    }));
    if (rosterSort === 'rank') {
      return base.sort(
        (left, right) =>
          left.liveRank - right.liveRank || left.frameOrder - right.frameOrder,
      );
    }
    return base.sort((left, right) => left.frameOrder - right.frameOrder);
  }, [displayNames, liveRankByFrameOrder, raceData.horseResult, rosterSort]);

  const visibleRaceTrackFrameOrderSet = useMemo(() => {
    if (visibleRaceTrackFrameOrders != null) return visibleRaceTrackFrameOrders;
    return new Set(currentSnapshot.horses.map((horse) => horse.frameOrder));
  }, [currentSnapshot.horses, visibleRaceTrackFrameOrders]);

  const allVisible = visibleRaceTrackFrameOrderSet.size >= horseCount;

  const displayedRaceTrackHorses = useMemo(
    () =>
      currentSnapshot.horses.filter((horse) =>
        visibleRaceTrackFrameOrderSet.has(horse.frameOrder),
      ),
    [currentSnapshot.horses, visibleRaceTrackFrameOrderSet],
  );

  const raceTrackTrailingDistance = useMemo(
    () =>
      displayedRaceTrackHorses.length > 0
        ? Math.min(...displayedRaceTrackHorses.map((horse) => horse.distance))
        : 0,
    [displayedRaceTrackHorses],
  );

  const raceTrackVisibleMeters = useMemo(() => {
    const usableWidthPx =
      raceTrackViewportWidthPx * (raceTrackMainUsableWidthPercent / 100);
    return Math.max(1, Math.floor(usableWidthPx / raceTrackPixelsPerMeter));
  }, [raceTrackViewportWidthPx]);

  const raceTrackLeadingDistance = useMemo(
    () =>
      displayedRaceTrackHorses.length > 0
        ? Math.max(...displayedRaceTrackHorses.map((horse) => horse.distance))
        : 0,
    [displayedRaceTrackHorses],
  );

  const raceTrackZeroDistance = useMemo(() => {
    const minZeroDistance = raceTrackLeadingDistance - raceTrackVisibleMeters;
    return Math.max(raceTrackTrailingDistance, minZeroDistance);
  }, [
    raceTrackLeadingDistance,
    raceTrackTrailingDistance,
    raceTrackVisibleMeters,
  ]);

  const raceTrackOverflowOrder = useMemo(() => {
    return displayedRaceTrackHorses
      .filter((horse) => horse.distance < raceTrackZeroDistance)
      .sort((left, right) => left.distance - right.distance)
      .map((horse) => horse.frameOrder);
  }, [displayedRaceTrackHorses, raceTrackZeroDistance]);

  const raceTrackOverflowIndexByFrameOrder = useMemo(
    () =>
      new Map(
        raceTrackOverflowOrder.map((frameOrder, index) => [frameOrder, index]),
      ),
    [raceTrackOverflowOrder],
  );

  const distanceToRaceTrackXPercent = (
    distance: number,
    frameOrder?: number,
  ) => {
    if (
      frameOrder != null &&
      distance < raceTrackZeroDistance &&
      raceTrackOverflowOrder.length > 0
    ) {
      const overflowIndex =
        raceTrackOverflowIndexByFrameOrder.get(frameOrder) ??
        raceTrackOverflowOrder.length - 1;
      const overflowRatio =
        (overflowIndex + 1) / (raceTrackOverflowOrder.length + 1);
      return (
        raceTrackLeftPercent + overflowRatio * raceTrackOverflowLeftWidthPercent
      );
    }

    const relativeDistance = Math.max(distance - raceTrackZeroDistance, 0);
    const usableWidthPx =
      raceTrackViewportWidthPx * (raceTrackMainUsableWidthPercent / 100);
    const ratio = clamp(
      (relativeDistance * raceTrackPixelsPerMeter) / Math.max(usableWidthPx, 1),
      0,
      1,
    );
    return clamp(
      raceTrackZeroPercent + ratio * raceTrackMainUsableWidthPercent,
      raceTrackZeroPercent,
      raceTrackOverflowRightPercent,
    );
  };

  const getRaceTrackHorsePosition = (horse: TelemetryHorseSnapshot) => {
    const horseResult = raceData.horseResult[horse.frameOrder];
    const finishOrder = horseResult?.finishOrder ?? 0;
    const finishTime = resolveValidFinishTime(horseResult?.finishTimeRaw);
    const finished = finishTime != null && currentTime >= finishTime;
    let xPercent = distanceToRaceTrackXPercent(
      horse.distance,
      horse.frameOrder,
    );
    let yPercent = clamp((horse.lanePosition / 5500) * 100, 12, 88);

    if (finished) {
      xPercent = finishAreaLeftPercent + finishAreaWidthPercent * 0.48;
      yPercent =
        horseCount <= 1
          ? 50
          : 13 + (finishOrder / Math.max(horseCount - 1, 1)) * 74;
    }

    return { xPercent, yPercent };
  };

  const activeInterferenceConnections = raceData.event.flatMap(
    (wrapper, eventIndex) => {
      const { event } = wrapper;
      if (!event) return [];
      const targetFrameOrders = getExternalSkillTargetFrameOrders(
        event,
        horseCount,
      );
      if (targetFrameOrders.length === 0) return [];

      const startTime = event.frameTime ?? 0;
      const resolvedDuration = resolveRaceSkillDurationParam(
        event.param[1],
        event.frameTime,
        event.param[2],
        inferredDistance,
      );
      const durationSeconds = resolvedDuration.isPermanent
        ? Math.max(maxTime - startTime, 0.8)
        : Math.max((resolvedDuration.durationParam ?? 0) / 10000, 0.8);
      if (
        currentTime < startTime ||
        currentTime > startTime + durationSeconds
      ) {
        return [];
      }

      const sourceFrameOrder = Number(event.param[0]);
      const sourceHorse = currentSnapshot.horses[sourceFrameOrder];
      if (
        !sourceHorse ||
        !visibleRaceTrackFrameOrderSet.has(sourceFrameOrder)
      ) {
        return [];
      }

      const sourcePosition = getRaceTrackHorsePosition(sourceHorse);
      const skillId = Number(event.param[1]);
      const skillName = umdb.skillName(skillId) || `技能 ${skillId}`;
      return targetFrameOrders.flatMap((targetFrameOrder) => {
        const targetHorse = currentSnapshot.horses[targetFrameOrder];
        if (
          !targetHorse ||
          !visibleRaceTrackFrameOrderSet.has(targetFrameOrder)
        ) {
          return [];
        }
        return [
          {
            key: `${eventIndex}-${sourceFrameOrder}-${targetFrameOrder}-${skillId}`,
            skillName,
            sourceFrameOrder,
            targetFrameOrder,
            sourcePosition,
            targetPosition: getRaceTrackHorsePosition(targetHorse),
          },
        ];
      });
    },
  );

  const toggleRaceTrackFrameOrderVisibility = (frameOrder: number) => {
    setVisibleRaceTrackFrameOrders((previous) => {
      const next = new Set(
        previous ?? currentSnapshot.horses.map((horse) => horse.frameOrder),
      );
      if (next.has(frameOrder)) {
        next.delete(frameOrder);
      } else {
        next.add(frameOrder);
      }
      return next;
    });
  };

  const focusOnlySelectedOrShowAll = () => {
    if (allVisible) {
      setVisibleRaceTrackFrameOrders(new Set([selectedHorse]));
    } else {
      setVisibleRaceTrackFrameOrders(null);
    }
  };

  const skillRows = useMemo<SkillLaneRow[]>(() => {
    const minimumDisplaySeconds =
      (minimumSkillBarWidthPx / skillTimelineWidth) * Math.max(maxTime, 1);
    const buildSkillRow = (
      skillEvent: RaceSimulateEventData,
      kind: Extract<SkillLaneKind, 'activated' | 'targeted'>,
      index: number,
    ): SkillLaneRow => {
      const resolvedDuration = resolveRaceSkillDurationParam(
        skillEvent.param[1],
        skillEvent.frameTime,
        skillEvent.param[2],
        inferredDistance,
      );
      const effectiveDurationParam = resolvedDuration.durationParam;
      const durationSeconds =
        resolvedDuration.isPermanent || effectiveDurationParam === -1
          ? Math.max(maxTime - (skillEvent.frameTime ?? 0), 0.6)
          : Math.max((effectiveDurationParam ?? 0) / 10000, 0.6);
      const sourceFrameOrder = skillEvent.param[0];

      return {
        key: `${kind}-${skillEvent.frameTime ?? 0}-${sourceFrameOrder}-${skillEvent.param[1]}-${skillEvent.param[2]}-${index}`,
        skillId: skillEvent.param[1],
        time: skillEvent.frameTime ?? 0,
        name:
          umdb.skillName(skillEvent.param[1]) || `技能 ${skillEvent.param[1]}`,
        durationLabel: formatSkillDuration(effectiveDurationParam),
        isPermanent: resolvedDuration.isPermanent,
        inferredFromSkillData: resolvedDuration.inferredFromSkillData,
        baseDurations: resolvedDuration.baseDurations,
        durationSeconds,
        displayDurationSeconds: Math.max(
          durationSeconds,
          minimumDisplaySeconds,
        ),
        kind,
        isRangeKnown: true,
        sourceName:
          kind === 'targeted'
            ? buildHorseName(
                displayNames[sourceFrameOrder] ?? '',
                sourceFrameOrder,
              )
            : undefined,
      };
    };

    const activatedRows = activeSkills.map((skillEvent, index) =>
      buildSkillRow(skillEvent, 'activated', index),
    );
    const targetedRows = targetedSkills.map((skillEvent, index) =>
      buildSkillRow(skillEvent, 'targeted', index),
    );
    const raceEventRows: SkillLaneRow[] = activeOtherRaceEvents.map(
      (event, index) => {
        const time = event?.frameTime ?? 0;
        const label = otherRaceEventLabels.get(event?.type!) ?? '事件';
        const durationSeconds = Math.max(1.2, minimumDisplaySeconds);
        return {
          key: `race-event-${event?.type}-${time}-${index}`,
          time,
          name: label,
          durationLabel: `${time.toFixed(2)}s`,
          isPermanent: false,
          inferredFromSkillData: false,
          baseDurations: [],
          durationSeconds,
          displayDurationSeconds: durationSeconds,
          kind: 'race-event',
          isRangeKnown: false,
        };
      },
    );
    const finishRows: SkillLaneRow[] = selectedHorseFinishRow
      ? [
          {
            ...selectedHorseFinishRow,
            displayDurationSeconds: Math.max(
              selectedHorseFinishRow.displayDurationSeconds,
              minimumDisplaySeconds,
            ),
          },
        ]
      : [];

    return [
      ...activatedRows,
      ...targetedRows,
      ...raceEventRows,
      ...finishRows,
    ].sort((left, right) => left.time - right.time);
  }, [
    activeOtherRaceEvents,
    activeSkills,
    displayNames,
    inferredDistance,
    maxTime,
    selectedHorseFinishRow,
    targetedSkills,
    umdb,
  ]);

  const timedSkillRows = useMemo(
    () => skillRows.filter((skill) => !skill.isPermanent),
    [skillRows],
  );

  const permanentSkillRows = useMemo(
    () => skillRows.filter((skill) => skill.isPermanent),
    [skillRows],
  );

  const currentlyActiveSkills = useMemo(
    () =>
      timedSkillRows.filter(
        (skill) =>
          skill.kind !== 'finish' &&
          currentTime >= skill.time &&
          currentTime <= skill.time + skill.durationSeconds,
      ),
    [currentTime, timedSkillRows],
  );

  const blockedSegments = useMemo(() => {
    const segments: Array<{
      startTime: number;
      endTime: number;
      blockedByFrameOrder: number;
    }> = [];
    if (frames.length === 0) return segments;
    let lastBlockedBy = -1;
    let segmentStartTime = 0;

    frames.forEach((frame, index) => {
      const previousTime = index === 0 ? 0 : (frames[index - 1].time ?? 0);
      const blockedBy =
        frame.horseFrame[selectedHorse]?.blockFrontHorseIndex ?? -1;
      if (blockedBy !== lastBlockedBy) {
        if (lastBlockedBy >= 0) {
          segments.push({
            startTime: segmentStartTime,
            endTime: previousTime,
            blockedByFrameOrder: lastBlockedBy,
          });
        }
        segmentStartTime = previousTime;
        lastBlockedBy = blockedBy;
      }
    });

    if (lastBlockedBy >= 0) {
      segments.push({
        startTime: segmentStartTime,
        endTime: frames[frames.length - 1].time ?? maxTime,
        blockedByFrameOrder: lastBlockedBy,
      });
    }

    return segments.filter((segment) => segment.endTime > segment.startTime);
  }, [frames, maxTime, selectedHorse]);

  const skillTracks = useMemo(() => {
    const tracks: (typeof timedSkillRows)[] = [];
    const minimumGapSeconds =
      (minimumSkillGapPx / skillTimelineWidth) * Math.max(maxTime, 1);

    timedSkillRows.forEach((skill) => {
      const targetTrack = tracks.find((track) => {
        const lastSkill = track[track.length - 1];
        const lastSkillEnd =
          lastSkill.time + lastSkill.displayDurationSeconds + minimumGapSeconds;
        return skill.time >= lastSkillEnd;
      });
      if (targetTrack) targetTrack.push(skill);
      else tracks.push([skill]);
    });
    return tracks;
  }, [maxTime, timedSkillRows]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('[role="dialog"]')) return;
      const tagName = target?.tagName ?? '';
      const isRangeInput =
        tagName === 'INPUT' && (target as HTMLInputElement).type === 'range';
      const isEditable =
        target?.isContentEditable ||
        (tagName === 'INPUT' && !isRangeInput) ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT';
      if (isEditable) return;

      if (event.code === 'Space') {
        event.preventDefault();
        togglePlayback();
        return;
      }
      if (isRangeInput) return;
      if (event.code === 'ArrowLeft') {
        event.preventDefault();
        if (!event.repeat) jumpToPreviousFrame();
        return;
      }
      if (event.code === 'ArrowRight') {
        event.preventDefault();
        if (!event.repeat) jumpToNextFrame();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [jumpToNextFrame, jumpToPreviousFrame, togglePlayback]);

  if (frames.length === 0) {
    return (
      <div className="uma-task-card px-6 py-14 text-center text-data text-slate-500">
        当前比赛没有可用帧数据，无法生成回放。
      </div>
    );
  }

  const selectedLiveRank = liveRankByFrameOrder.get(selectedHorse);
  const selectedOrderIconPath = getOrderIconPath(selectedLiveRank);
  const selectedColor = palette[selectedHorse % palette.length];
  const selectedInitialHp = initialHpByFrameOrder.get(selectedHorse) ?? 1;
  const selectedHpRatio = clamp(
    (selectedHorseTelemetry?.hp ?? 0) / selectedInitialHp,
    0,
    1,
  );
  const selectedBlockerName =
    selectedHorseTelemetry != null &&
    selectedHorseTelemetry.blockFrontHorseIndex >= 0
      ? buildHorseName(
          displayNames[selectedHorseTelemetry.blockFrontHorseIndex] ?? '',
          selectedHorseTelemetry.blockFrontHorseIndex,
        )
      : '';

  const { surfaceClass: trackSurfaceClass, gridLineClass: trackGridLineColor } =
    trackSurfaceStyle(course?.surface);

  const playheadPercent =
    chartLeftRatio +
    ((100 - chartLeftRatio - chartRightRatio) * currentTime) /
      Math.max(maxTime, 1);

  const hoverPlayheadPercent =
    hoverTime != null
      ? chartLeftRatio +
        ((100 - chartLeftRatio - chartRightRatio) * hoverTime) /
          Math.max(maxTime, 1)
      : null;

  const finishTimePercent =
    maxTime > 0 && selectedHorseFinishTime != null
      ? clamp((selectedHorseFinishTime / maxTime) * 100, 0, 100)
      : null;

  const staggeredRaceEvents = (() => {
    const laneLastX: number[] = [];
    return activeOtherRaceEvents.map((event, index) => {
      const time = event?.frameTime ?? 0;
      const label = otherRaceEventLabels.get(event?.type!) ?? '事件';
      const x = getX(time);
      let lane = laneLastX.findIndex((lastX) => x - lastX >= 48);
      if (lane < 0) {
        lane = Math.min(laneLastX.length, 3);
      }
      laneLastX[lane] = x;
      return {
        key: `other-event-${time}-${index}`,
        label,
        x,
        y: plotTop + 12 + lane * 12,
      };
    });
  })();

  const workspaceStickyStyle = {
    '--replay-roster-top': `${transportBarHeight + 12}px`,
    '--replay-roster-max-h': `calc(100vh - ${transportBarHeight + 92}px)`,
  } as React.CSSProperties;

  return (
    <div className="space-y-3.5">
      {/* 1. Unified Transport & Synchronized Scrubber Bar */}
      <section
        ref={transportBarRef}
        aria-label="回放控制栏"
        className="uma-task-card sticky top-0 z-20 px-3.5 py-2.5 sm:px-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Transport Buttons */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={togglePlayback}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl px-3.5 text-label font-semibold transition-colors ${
                isPlaying
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'bg-emerald-700 text-white hover:bg-emerald-800'
              }`}
            >
              {isPlaying ? (
                <Pause size={14} aria-hidden="true" />
              ) : (
                <Play size={14} aria-hidden="true" />
              )}
              <span>{isPlaying ? '暂停' : '播放'}</span>
            </button>
            <button
              type="button"
              aria-label="上一帧"
              title="上一帧 (←)"
              onClick={jumpToPreviousFrame}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <SkipBack size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="下一帧"
              title="下一帧 (→)"
              onClick={jumpToNextFrame}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <SkipForward size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="复位"
              title="回到起点"
              onClick={() => {
                setIsPlaying(false);
                setCurrentTime(0);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          </div>

          {/* Speed Switch */}
          <div
            role="group"
            aria-label="回放倍率"
            className="inline-flex rounded-xl bg-slate-100 p-0.5"
          >
            {[1, 2, 4, 8].map((speed) => (
              <button
                key={speed}
                type="button"
                aria-pressed={playSpeed === speed}
                onClick={() => setPlaySpeed(speed)}
                className={`rounded-lg px-2 py-1 text-caption font-semibold tabular-nums transition-colors ${
                  playSpeed === speed
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {speed}x
              </button>
            ))}
          </div>

          {/* Precision Scrubber */}
          <div className="order-last flex min-w-[220px] flex-1 basis-full flex-col gap-1 md:order-none md:basis-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 text-caption tabular-nums">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-slate-900">
                  {currentTime.toFixed(2)}s
                </span>
                <span className="text-slate-400">/ {maxTime.toFixed(2)}s</span>
                {selectedHorseTelemetry ? (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                    {selectedHorseTelemetry.distance.toFixed(1)}m
                    {trackDistance > 0 ? ` / ${trackDistance}m` : ''}
                  </span>
                ) : null}
              </div>
              {currentCourseSectionText ? (
                <span className="truncate font-medium text-emerald-800">
                  {currentCourseSectionText}
                </span>
              ) : null}
            </div>
            <div className="relative flex items-center">
              <input
                type="range"
                aria-label="回放进度"
                min={0}
                max={maxTime}
                step={0.01}
                value={currentTime}
                onChange={(event) => {
                  setIsPlaying(false);
                  setCurrentTime(Number(event.target.value));
                }}
                className="relative z-10 h-3 w-full cursor-pointer accent-emerald-700"
              />
              {finishTimePercent != null && selectedHorseFinishTime != null ? (
                <span
                  aria-hidden="true"
                  title={`完赛 ${selectedHorseFinishTime.toFixed(2)}s`}
                  className="pointer-events-none absolute top-0 bottom-0 z-0 w-0.5 bg-rose-500/80"
                  style={{ left: `${finishTimePercent}%` }}
                />
              ) : null}
            </div>
          </div>

          {/* Compact Keycap Hint */}
          <div className="hidden items-center gap-1 text-[11px] text-slate-400 xl:flex">
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-[10px] text-slate-600">
              Space
            </kbd>
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-sans text-[10px] text-slate-600">
              ← →
            </kbd>
          </div>
        </div>
      </section>

      {/* 2. Main Side-by-Side Workspace: Visual Stage (Left) + Live Roster (Right) */}
      <div
        style={workspaceStickyStyle}
        className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_272px] xl:grid-cols-[minmax(0,1fr)_300px]"
      >
        {/* Left Column: Live Track + Telemetry + Skill Timeline */}
        <div className="min-w-0 space-y-3.5">
          {/* Card A: Focused Horse Live HUD + 2D Live Race Track */}
          <section className="uma-task-card overflow-hidden p-3.5 sm:p-4">
            {/* Focused Horse Live HUD Strip */}
            {selectedHorseTelemetry != null ? (
              <div className="mb-3 flex flex-col gap-2.5 border-b border-slate-100 pb-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-11 w-11 flex-none items-center justify-center">
                    {iconPathByFrameOrder[selectedHorse] ? (
                      <AssetIcon
                        path={iconPathByFrameOrder[selectedHorse]!}
                        alt={selectedHorseName}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-full text-caption font-bold text-white"
                        style={{ backgroundColor: selectedColor }}
                      >
                        {selectedHorse + 1}
                      </span>
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: selectedColor }}
                      />
                      <h3 className="truncate text-data font-bold text-slate-900">
                        {selectedHorseName}
                      </h3>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                        #{selectedHorse + 1} 闸
                      </span>
                      {selectedOrderIconPath ? (
                        <AssetIcon
                          path={selectedOrderIconPath}
                          alt={`第${selectedLiveRank}名`}
                          className="h-4 w-8 object-contain"
                        />
                      ) : null}
                      {!selectedOrderIconPath && selectedLiveRank != null ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">
                          第 {selectedLiveRank} 名
                        </span>
                      ) : null}
                    </div>

                    {/* Live Status & Active Skills Strip */}
                    {(selectedBlockerName ||
                      selectedHorseTelemetry.temptationMode > 0 ||
                      currentlyActiveSkills.length > 0) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {selectedBlockerName ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                            <AlertTriangle size={11} aria-hidden="true" />被{' '}
                            {selectedBlockerName} 阻挡
                          </span>
                        ) : null}
                        {selectedHorseTelemetry.temptationMode > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Flame size={11} aria-hidden="true" />
                            焦躁
                          </span>
                        ) : null}
                        {currentlyActiveSkills.map((skill) => (
                          <span
                            key={`live-skill-${skill.key}`}
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-white ${liveSkillPillClass(skill.kind)}`}
                          >
                            <Sparkles size={10} aria-hidden="true" />
                            {getSkillLaneDisplayName(skill)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline Real-Time Telemetry Pills */}
                <div className="flex flex-wrap items-center gap-1.5 text-caption tabular-nums">
                  <div className="rounded-xl border border-teal-200/70 bg-teal-50/70 px-2.5 py-1">
                    <span className="text-teal-700">速度 </span>
                    <strong className="font-mono text-data font-bold text-slate-900">
                      {selectedHorseTelemetry.speed.toFixed(1)}
                    </strong>
                    <span className="ml-0.5 text-[11px] text-teal-700/80">
                      m/s
                    </span>
                  </div>
                  <div className="rounded-xl border border-violet-200/70 bg-violet-50/70 px-2.5 py-1">
                    <span className="text-violet-700">加速 </span>
                    <strong className="font-mono text-data font-bold text-slate-900">
                      {selectedHorseTelemetry.acceleration >= 0 ? '+' : ''}
                      {selectedHorseTelemetry.acceleration.toFixed(2)}
                    </strong>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-rose-200/70 bg-rose-50/70 px-2.5 py-1">
                    <span className="text-rose-700">体力</span>
                    <span className="h-1.5 w-10 overflow-hidden rounded-full bg-rose-200/80">
                      <span
                        className={`block h-full rounded-full ${hpBarClass(selectedHpRatio)}`}
                        style={{
                          width: `${Math.round(selectedHpRatio * 100)}%`,
                        }}
                      />
                    </span>
                    <strong className="font-mono text-data font-bold text-slate-900">
                      {selectedHorseTelemetry.hp.toFixed(0)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-sky-200/70 bg-sky-50/70 px-2.5 py-1">
                    <span className="text-sky-700">车道 </span>
                    <strong className="font-mono text-data font-bold text-slate-900">
                      {selectedHorseTelemetry.lanePosition.toFixed(0)}
                    </strong>
                  </div>
                </div>
              </div>
            ) : null}

            {/* 2D Live Race Track */}
            <div className="relative">
              <div
                ref={raceTrackContainerRef}
                className={`relative h-64 overflow-hidden rounded-2xl border sm:h-72 ${trackSurfaceClass}`}
              >
                {/* Inner / Outer Rail Guides */}
                <div className="pointer-events-none absolute left-2 top-1.5 z-[2] rounded bg-white/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  内道
                </div>
                <div className="pointer-events-none absolute bottom-1.5 left-2 z-[2] rounded bg-white/75 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  外道
                </div>

                {/* Live Interference / Window Overlay */}
                <div className="pointer-events-none absolute right-[10%] top-1.5 z-[6] flex items-center gap-1.5">
                  {activeInterferenceConnections.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-rose-700 shadow-sm">
                      <span className="w-4 border-t-2 border-dashed border-rose-600" />
                      闸技能生效 ({activeInterferenceConnections.length})
                    </span>
                  ) : null}
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-500">
                    头马 {raceTrackLeadingDistance.toFixed(0)}m
                  </span>
                </div>

                {raceTrackOverflowOrder.length > 0 ? (
                  <div
                    className="pointer-events-none absolute inset-y-0 border-r border-amber-300/80 bg-amber-100/35"
                    style={{
                      left: '0%',
                      width: `${raceTrackZeroPercent}%`,
                    }}
                  >
                    <div className="absolute right-1.5 top-7 whitespace-nowrap text-[10px] font-semibold text-amber-800 sm:top-1.5 sm:text-[11px]">
                      落后区
                    </div>
                  </div>
                ) : null}

                {Array.from(
                  { length: raceTrackVisibleMeters + 1 },
                  (_, meter) => {
                    const xPercent = distanceToRaceTrackXPercent(
                      raceTrackZeroDistance + meter,
                    );
                    const showLabel =
                      meter % 2 === 0 && meter < raceTrackVisibleMeters;
                    return (
                      <div
                        key={`meter-${meter}`}
                        className="pointer-events-none absolute inset-y-0"
                        style={{ left: `${xPercent}%` }}
                      >
                        <div
                          className={`absolute inset-y-0 border-l ${trackGridLineColor}`}
                        />
                        {showLabel ? (
                          <div className="absolute bottom-1 left-1 text-[10px] font-medium tabular-nums text-slate-500/80">
                            {meter}m
                          </div>
                        ) : null}
                      </div>
                    );
                  },
                )}

                {Array.from({ length: 7 }, (_, index) => (
                  <div
                    key={index}
                    className={`pointer-events-none absolute left-0 right-0 border-t border-dashed ${trackGridLineColor}`}
                    style={{ top: `${((index + 1) / 8) * 100}%` }}
                  />
                ))}

                {/* Interference Skill Arrows */}
                {activeInterferenceConnections.length > 0 ? (
                  <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-visible">
                    <defs>
                      <marker
                        id="interference-arrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="6"
                        refY="3"
                        orient="auto"
                        markerUnits="strokeWidth"
                      >
                        <path d="M0,0 L0,6 L7,3 z" fill="#e11d48" />
                      </marker>
                    </defs>
                    {activeInterferenceConnections.map((connection) => (
                      <g key={connection.key}>
                        <line
                          x1={`${connection.sourcePosition.xPercent}%`}
                          y1={`${connection.sourcePosition.yPercent}%`}
                          x2={`${connection.targetPosition.xPercent}%`}
                          y2={`${connection.targetPosition.yPercent}%`}
                          stroke="#e11d48"
                          strokeWidth="2.2"
                          strokeDasharray="6 4"
                          markerEnd="url(#interference-arrow)"
                          opacity="0.9"
                        />
                        <title>
                          {`${connection.skillName}: ${buildHorseName(
                            displayNames[connection.sourceFrameOrder] ?? '',
                            connection.sourceFrameOrder,
                          )} → ${buildHorseName(
                            displayNames[connection.targetFrameOrder] ?? '',
                            connection.targetFrameOrder,
                          )}`}
                        </title>
                      </g>
                    ))}
                  </svg>
                ) : null}

                {/* Blocked Front Line */}
                {selectedHorseTelemetry != null &&
                selectedHorseTelemetry.blockFrontHorseIndex >= 0
                  ? (() => {
                      const targetHorse = currentSnapshot.horses.find(
                        (horse) =>
                          horse.frameOrder ===
                          selectedHorseTelemetry.blockFrontHorseIndex,
                      );
                      if (
                        !targetHorse ||
                        !visibleRaceTrackFrameOrderSet.has(
                          targetHorse.frameOrder,
                        )
                      ) {
                        return null;
                      }
                      const from = getRaceTrackHorsePosition(
                        selectedHorseTelemetry,
                      );
                      const to = getRaceTrackHorsePosition(targetHorse);
                      return (
                        <svg className="pointer-events-none absolute inset-0 z-[6] h-full w-full">
                          <line
                            x1={`${from.xPercent}%`}
                            y1={`${from.yPercent}%`}
                            x2={`${to.xPercent}%`}
                            y2={`${to.yPercent}%`}
                            stroke="#dc2626"
                            strokeWidth="2.2"
                            strokeDasharray="5 4"
                          />
                        </svg>
                      );
                    })()
                  : null}

                {/* Finish Zone */}
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 min-w-[38px] border-l-2 border-dashed border-rose-400/75 bg-white/55"
                  style={{ width: `${finishAreaWidthPercent}%` }}
                >
                  <div className="absolute inset-x-0 top-1.5 whitespace-nowrap text-center text-[10px] font-semibold text-rose-700/80 sm:text-[11px]">
                    <span className="sm:hidden">终点</span>
                    <span className="hidden sm:inline">完赛区</span>
                  </div>
                </div>

                {/* Horses on Track — Unboxed Portraits so Ears Stay Free! */}
                {displayedRaceTrackHorses.map((horse) => {
                  const finishOrder =
                    raceData.horseResult[horse.frameOrder]?.finishOrder ?? 0;
                  const position = getRaceTrackHorsePosition(horse);
                  const liveRank = liveRankByFrameOrder.get(horse.frameOrder);
                  const selected = horse.frameOrder === selectedHorse;
                  const horseColor = palette[horse.frameOrder % palette.length];
                  const horseName = buildHorseName(
                    displayNames[horse.frameOrder] ?? '',
                    horse.frameOrder,
                  );

                  return (
                    <div
                      key={horse.frameOrder}
                      className="absolute"
                      style={{
                        left: `${position.xPercent}%`,
                        top: `${position.yPercent}%`,
                        transform: 'translate(-50%, -50%)',
                        zIndex: selected ? 20 : 10,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => selectHorse(horse.frameOrder)}
                        className={`group relative flex h-11 w-11 items-center justify-center transition-transform ${
                          selected
                            ? 'scale-110'
                            : 'cursor-pointer hover:scale-105'
                        }`}
                        title={`${horseName} | 第${liveRank ?? finishOrder + 1}名 | ${horse.speed.toFixed(1)}m/s | 车道 ${horse.lanePosition.toFixed(0)} | ${horse.distance.toFixed(1)}m`}
                      >
                        {selected ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -bottom-1 left-1/2 h-2 w-8 -translate-x-1/2 rounded-full opacity-45 blur-[2px]"
                            style={{ backgroundColor: horseColor }}
                          />
                        ) : null}

                        {iconPathByFrameOrder[horse.frameOrder] ? (
                          <AssetIcon
                            path={iconPathByFrameOrder[horse.frameOrder]!}
                            alt={horseName}
                            className={`h-full w-full object-contain ${
                              selected
                                ? 'drop-shadow-[0_3px_6px_rgba(15,23,42,0.35)]'
                                : 'drop-shadow-[0_1px_2px_rgba(15,23,42,0.22)]'
                            }`}
                          />
                        ) : (
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-full text-caption font-bold text-white shadow-sm"
                            style={{ backgroundColor: horseColor }}
                          >
                            {horse.frameOrder + 1}
                          </span>
                        )}

                        {/* Compact Rank Pill Anchored at Bottom-Right (Never Covers Face) */}
                        <span
                          className="absolute -bottom-0.5 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white ring-1 ring-white shadow-sm tabular-nums"
                          style={{
                            backgroundColor: selected ? '#dc2626' : horseColor,
                          }}
                        >
                          {liveRank ?? finishOrder + 1}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Card B: Telemetry Curve + Course Bands + Interactive Skill Timeline */}
          <section className="uma-task-card p-3.5 sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="遥测指标"
                  className="inline-flex rounded-xl bg-slate-100 p-0.5"
                >
                  {(Object.keys(metricMeta) as MetricKey[]).map((metric) => (
                    <button
                      key={metric}
                      type="button"
                      aria-pressed={selectedMetric === metric}
                      onClick={() => setSelectedMetric(metric)}
                      className={`rounded-lg px-3 py-1 text-label font-semibold transition-colors ${
                        selectedMetric === metric
                          ? 'bg-white text-emerald-800 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {metricMeta[metric].label}
                    </button>
                  ))}
                </div>
                {metricMeta[selectedMetric].unit ? (
                  <span className="text-caption text-slate-400">
                    单位 {metricMeta[selectedMetric].unit}
                  </span>
                ) : null}
              </div>

              {/* Legend + Permanent Skills Popover */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-violet-600" />
                  自身技能
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-orange-600" />
                  受击
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-teal-600" />
                  赛道事件
                </span>
                {blockedSegments.length > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-sm bg-red-500" />
                    阻挡
                  </span>
                ) : null}

                <div ref={permanentMenuRef} className="relative">
                  <button
                    type="button"
                    aria-expanded={showPermanentSkills}
                    onClick={() => setShowPermanentSkills((value) => !value)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-caption font-semibold text-slate-700 transition-colors hover:bg-white"
                  >
                    <Layers size={12} aria-hidden="true" />
                    <span>永久技能</span>
                    <span className="rounded bg-slate-200/80 px-1 text-[10px] tabular-nums text-slate-700">
                      {permanentSkillRows.length}
                    </span>
                  </button>
                  {showPermanentSkills ? (
                    <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-60 rounded-xl border border-slate-200 bg-white/98 p-2 shadow-xl">
                      {permanentSkillRows.length === 0 ? (
                        <div className="px-2 py-1.5 text-caption text-slate-400">
                          无永久/被动技能
                        </div>
                      ) : (
                        <div className="max-h-56 space-y-1 overflow-y-auto">
                          {permanentSkillRows.map((skill) => (
                            <div
                              key={skill.key}
                              className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-caption text-slate-700"
                              title={`${skill.name} | ${skill.time.toFixed(2)}s | 永久`}
                            >
                              <div className="truncate font-medium">
                                {skill.name}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Synchronized Scroll Stage for Chart + Course Bands + Skill Timeline */}
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[540px] lg:min-w-0">
                {/* Interactive SVG Telemetry Chart + Course Bands */}
                <div className="relative [scrollbar-gutter:stable]">
                  <svg
                    viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                    className="w-full cursor-crosshair select-none touch-pan-x touch-pan-y"
                    onPointerDown={handleChartPointerDown}
                    onPointerMove={handleChartPointerMove}
                    onPointerUp={handleChartPointerUp}
                    onPointerLeave={handleChartPointerLeave}
                  >
                    {/* Plot Backdrop */}
                    <rect
                      x={chartPadding.left}
                      y={plotTop}
                      width={
                        chartWidth - chartPadding.left - chartPadding.right
                      }
                      height={plotBottom - plotTop}
                      rx="6"
                      fill="rgba(248, 250, 252, 0.65)"
                    />

                    {yAxisTicks.map((value) => {
                      const y = getY(value);
                      return (
                        <g key={value}>
                          <line
                            x1={chartPadding.left}
                            y1={y}
                            x2={chartWidth - chartPadding.right}
                            y2={y}
                            stroke="rgba(148,163,184,0.22)"
                            strokeDasharray="3 4"
                            strokeWidth="1"
                          />
                          <text
                            x={chartWidth - chartPadding.right + 8}
                            y={y + 3.5}
                            fontSize="10"
                            fill="#64748b"
                          >
                            {metricMeta[selectedMetric].formatter(value)}
                            {metricMeta[selectedMetric].unit}
                          </text>
                        </g>
                      );
                    })}

                    {[0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => {
                      const time = maxTime * ratio;
                      const x = getX(time);
                      return (
                        <g key={ratio}>
                          <line
                            x1={x}
                            y1={plotTop}
                            x2={x}
                            y2={plotBottom}
                            stroke="rgba(148,163,184,0.16)"
                            strokeWidth="1"
                          />
                          <text
                            x={x}
                            y={chartHeight - 8}
                            textAnchor="middle"
                            fontSize="10"
                            fill="#64748b"
                          >
                            {time.toFixed(1)}s
                          </text>
                        </g>
                      );
                    })}

                    <line
                      x1={chartPadding.left}
                      y1={plotTop}
                      x2={chartPadding.left}
                      y2={plotBottom}
                      stroke="#cbd5e1"
                      strokeWidth="1"
                    />

                    {/* Non-selected lines first, selected line on top */}
                    {linePaths
                      .filter(
                        (line) =>
                          line.frameOrder !== selectedHorse &&
                          visibleRaceTrackFrameOrderSet.has(line.frameOrder),
                      )
                      .map((line) => (
                        <path
                          key={line.frameOrder}
                          d={line.path}
                          fill="none"
                          stroke={line.color}
                          strokeWidth={1.5}
                          strokeOpacity={0.26}
                        />
                      ))}

                    {linePaths
                      .filter(
                        (line) =>
                          line.frameOrder === selectedHorse &&
                          visibleRaceTrackFrameOrderSet.has(line.frameOrder),
                      )
                      .map((line) => (
                        <path
                          key={line.frameOrder}
                          d={line.path}
                          fill="none"
                          stroke={line.color}
                          strokeWidth={3.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      ))}

                    {/* Selected Horse Finish Marker */}
                    {selectedHorseFinishTime != null ? (
                      <g>
                        <line
                          x1={getX(selectedHorseFinishTime)}
                          y1={plotTop}
                          x2={getX(selectedHorseFinishTime)}
                          y2={plotBottom}
                          stroke="#dc2626"
                          strokeDasharray="4 4"
                          strokeWidth="1.5"
                        />
                        <text
                          x={getX(selectedHorseFinishTime)}
                          y={plotTop - 6}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill="#dc2626"
                        >
                          完赛
                        </text>
                      </g>
                    ) : null}

                    {/* Selected Horse Race Events */}
                    {staggeredRaceEvents.map((eventItem) => (
                      <g key={eventItem.key}>
                        <line
                          x1={eventItem.x}
                          y1={plotTop}
                          x2={eventItem.x}
                          y2={plotBottom}
                          stroke="#0d9488"
                          strokeDasharray="3 4"
                          strokeWidth="1.3"
                        />
                        <text
                          x={eventItem.x}
                          y={eventItem.y}
                          textAnchor="middle"
                          fontSize="9"
                          fontWeight="600"
                          fill="#0f766e"
                        >
                          {eventItem.label}
                        </text>
                      </g>
                    ))}

                    {/* Current Playhead */}
                    <g>
                      <line
                        x1={getX(currentTime)}
                        y1={plotTop}
                        x2={getX(currentTime)}
                        y2={plotBottom}
                        stroke="#15803d"
                        strokeWidth="2"
                      />
                      <circle
                        cx={getX(currentTime)}
                        cy={plotTop}
                        r="3.5"
                        fill="#15803d"
                      />
                    </g>

                    {hoverTime != null ? (
                      <line
                        x1={getX(hoverTime)}
                        y1={plotTop}
                        x2={getX(hoverTime)}
                        y2={plotBottom}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                        strokeWidth="1.2"
                      />
                    ) : null}

                    {/* Dedicated Course Band Rows Below Plot */}
                    {[
                      {
                        key: 'phase-text',
                        y: plotBottom + 20,
                        title: '阶段',
                        segments: stageSegments,
                      },
                      {
                        key: 'track-text',
                        y: plotBottom + 40,
                        title: '弯直',
                        segments: trackTypeSegments,
                      },
                      {
                        key: 'slope-text',
                        y: plotBottom + 60,
                        title: '坡道',
                        segments: slopeSegments,
                      },
                    ].map((row) => (
                      <g key={row.key}>
                        <text
                          x={chartPadding.left - 10}
                          y={row.y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="600"
                          fill="#64748b"
                        >
                          {row.title}
                        </text>
                        {row.segments.map((segment) => {
                          const xStart = getX(
                            distanceToTime(segment.startDistance),
                          );
                          const xEnd = getX(
                            distanceToTime(segment.endDistance),
                          );
                          const width = Math.max(xEnd - xStart, 0);
                          if (width <= 4) return null;
                          return (
                            <g key={segment.key}>
                              <rect
                                x={xStart}
                                y={row.y - 8}
                                width={width}
                                height={16}
                                rx="3"
                                fill={segment.fill}
                                stroke={segment.stroke}
                                strokeWidth="0.8"
                              >
                                <title>
                                  {`${segment.label} · ${Math.round(segment.startDistance)}–${Math.round(segment.endDistance)}m`}
                                </title>
                              </rect>
                              {courseBandLabelFits(segment.label, width) ? (
                                <text
                                  x={xStart + width / 2}
                                  y={row.y + 3.5}
                                  textAnchor="middle"
                                  fontSize="9"
                                  fontWeight="600"
                                  fill={segment.text}
                                >
                                  {segment.label}
                                </text>
                              ) : null}
                            </g>
                          );
                        })}
                      </g>
                    ))}
                  </svg>

                  {/* Smart Flipping Hover Tooltip */}
                  {hoverDisplaySnapshot != null && hoverLeftRatio != null ? (
                    <div
                      className="pointer-events-none absolute top-2 z-20 w-56 max-w-[calc(100%-16px)] rounded-xl border border-slate-200/95 bg-white/95 p-2.5 shadow-xl"
                      style={
                        hoverLeftRatio > 0.5
                          ? {
                              right: `${clamp((1 - hoverLeftRatio) * 100 + 2, 2, 62)}%`,
                            }
                          : {
                              left: `${clamp(hoverLeftRatio * 100 + 2, 2, 62)}%`,
                            }
                      }
                    >
                      <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 pb-1.5 text-caption">
                        <strong className="font-mono text-slate-900">
                          {hoverDisplaySnapshot.time.toFixed(2)}s
                        </strong>
                        <span className="text-slate-400">点击/拖动定位</span>
                      </div>
                      <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
                        {[...hoverDisplaySnapshot.horses]
                          .filter((horse) =>
                            visibleRaceTrackFrameOrderSet.has(horse.frameOrder),
                          )
                          .sort(
                            (left, right) =>
                              metricMeta[selectedMetric].getValue(right) -
                              metricMeta[selectedMetric].getValue(left),
                          )
                          .map((horse) => (
                            <div
                              key={horse.frameOrder}
                              className={`flex items-center justify-between gap-2 rounded-lg px-2 py-0.5 text-[11px] ${
                                horse.frameOrder === selectedHorse
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-slate-50 text-slate-700'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{
                                    backgroundColor:
                                      horse.frameOrder === selectedHorse
                                        ? '#ffffff'
                                        : palette[
                                            horse.frameOrder % palette.length
                                          ],
                                  }}
                                />
                                <span className="truncate font-medium">
                                  {buildHorseName(
                                    displayNames[horse.frameOrder] ?? '',
                                    horse.frameOrder,
                                  )}
                                </span>
                              </span>
                              <span className="shrink-0 font-mono tabular-nums">
                                {metricMeta[selectedMetric].formatter(
                                  metricMeta[selectedMetric].getValue(horse),
                                )}
                                {metricMeta[selectedMetric].unit}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Interactive Skill & Event Timeline (Click any bar to seek!) */}
                <div className="mt-2 border-t border-slate-100 pt-2.5">
                  {blockedSegments.length > 0 ? (
                    <div className="mb-1.5 [scrollbar-gutter:stable]">
                      <div className="relative h-5">
                        <div
                          className="absolute pr-2 text-right text-[10px] font-semibold leading-5 text-rose-600"
                          style={{ left: 0, width: `${chartLeftRatio}%` }}
                        >
                          阻挡
                        </div>
                        <div
                          className="absolute inset-y-0 overflow-hidden rounded-md border border-rose-200/70 bg-rose-50/75"
                          style={{
                            left: `${chartLeftRatio}%`,
                            right: `${chartRightRatio}%`,
                          }}
                        >
                          {blockedSegments.map((segment, index) => {
                            const left =
                              (segment.startTime / Math.max(maxTime, 1)) * 100;
                            const width =
                              ((segment.endTime - segment.startTime) /
                                Math.max(maxTime, 1)) *
                              100;
                            const blockedByName = buildHorseName(
                              displayNames[segment.blockedByFrameOrder] ?? '',
                              segment.blockedByFrameOrder,
                            );
                            return (
                              <button
                                key={`${segment.startTime}-${segment.endTime}-${index}`}
                                type="button"
                                onClick={() => {
                                  setIsPlaying(false);
                                  setCurrentTime(segment.startTime);
                                }}
                                className="absolute top-0.5 h-4 overflow-hidden rounded bg-rose-500/90 px-1 text-left text-[10px] font-semibold leading-4 text-white hover:bg-rose-600"
                                style={{
                                  left: `${left}%`,
                                  width: `${Math.min(Math.max(width, 2.8), 100 - left)}%`,
                                }}
                                title={`阻挡 ${segment.startTime.toFixed(2)}s - ${segment.endTime.toFixed(2)}s | ${blockedByName}（点击跳转）`}
                              >
                                阻挡
                              </button>
                            );
                          })}
                        </div>
                        <div
                          className="pointer-events-none absolute inset-y-0 w-px bg-emerald-600/80"
                          style={{ left: `${playheadPercent}%` }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {skillTracks.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-caption text-slate-400">
                      无时序技能事件
                    </div>
                  ) : (
                    <div className="relative max-h-[216px] overflow-y-auto [scrollbar-gutter:stable]">
                      <div className="relative space-y-1">
                        {skillTracks.map((track, trackIndex) => (
                          <div key={trackIndex} className="relative h-5">
                            <div
                              className="absolute pr-2 text-right text-[10px] font-semibold tabular-nums leading-5 text-slate-400"
                              style={{ left: 0, width: `${chartLeftRatio}%` }}
                            >
                              L{trackIndex + 1}
                            </div>
                            <div
                              className="absolute h-5 overflow-hidden rounded-md border border-slate-200/80 bg-slate-50/90"
                              style={{
                                left: `${chartLeftRatio}%`,
                                right: `${chartRightRatio}%`,
                              }}
                            >
                              {track.map((skill) => {
                                const rawLeft =
                                  (skill.time / Math.max(maxTime, 1)) * 100;
                                const rawWidth =
                                  (skill.displayDurationSeconds /
                                    Math.max(maxTime, 1)) *
                                  100;
                                const clampedWidth = Math.min(
                                  Math.max(rawWidth, 0),
                                  100,
                                );
                                const left =
                                  skill.kind === 'finish'
                                    ? Math.max(
                                        0,
                                        Math.min(rawLeft, 100 - clampedWidth),
                                      )
                                    : rawLeft;
                                const width = Math.min(
                                  clampedWidth,
                                  100 - left,
                                );
                                const activeNow =
                                  currentTime >= skill.time &&
                                  currentTime <=
                                    skill.time + skill.durationSeconds;
                                const displayName =
                                  getSkillLaneDisplayName(skill);
                                const laneColor = getSkillLaneColor(
                                  skill.kind,
                                  activeNow,
                                );
                                const title = [
                                  displayName,
                                  skill.sourceName
                                    ? `来自 ${skill.sourceName}`
                                    : null,
                                  `${skill.time.toFixed(2)}s`,
                                  skill.durationLabel,
                                  '点击跳转',
                                ]
                                  .filter(Boolean)
                                  .join(' | ');

                                return (
                                  <button
                                    key={skill.key}
                                    type="button"
                                    onClick={() => {
                                      setIsPlaying(false);
                                      setCurrentTime(skill.time);
                                    }}
                                    className={`absolute top-0.5 h-4 cursor-pointer overflow-hidden rounded-r px-1 text-left text-[11px] font-medium leading-4 text-white transition-colors ${
                                      skill.isRangeKnown
                                        ? getSkillLaneClassName(
                                            skill.kind,
                                            activeNow,
                                          )
                                        : ''
                                    }`}
                                    style={{
                                      left: `${left}%`,
                                      width: `${width}%`,
                                      borderLeft: skill.isRangeKnown
                                        ? undefined
                                        : `3px solid ${laneColor}`,
                                      background: skill.isRangeKnown
                                        ? undefined
                                        : `linear-gradient(90deg, ${laneColor}E6 0%, ${laneColor}99 45%, ${laneColor}00 100%)`,
                                    }}
                                    title={title}
                                  >
                                    <span className="block truncate">
                                      {displayName}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        <div
                          className="pointer-events-none absolute inset-y-0 w-px bg-emerald-600/85"
                          style={{ left: `${playheadPercent}%` }}
                        />
                        {hoverPlayheadPercent != null ? (
                          <div
                            className="pointer-events-none absolute inset-y-0 w-px bg-slate-400/70"
                            style={{ left: `${hoverPlayheadPercent}%` }}
                          />
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right Sticky Live Roster */}
        <aside className="uma-task-card flex flex-col overflow-hidden lg:sticky lg:top-[var(--replay-roster-top)] lg:max-h-[var(--replay-roster-max-h)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5">
            <div className="flex items-center gap-1.5">
              <h4 className="text-label font-semibold text-slate-900">
                参赛马娘
              </h4>
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                {horseCount}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <div
                role="group"
                aria-label="排序方式"
                className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={rosterSort === 'rank'}
                  onClick={() => setRosterSort('rank')}
                  className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                    rosterSort === 'rank'
                      ? 'bg-white text-emerald-800 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  位次
                </button>
                <button
                  type="button"
                  aria-pressed={rosterSort === 'gate'}
                  onClick={() => setRosterSort('gate')}
                  className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                    rosterSort === 'gate'
                      ? 'bg-white text-emerald-800 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  马号
                </button>
              </div>
              <button
                type="button"
                onClick={focusOnlySelectedOrShowAll}
                className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                title={allVisible ? '只看当前选中马娘' : '显示全部马娘'}
              >
                {allVisible ? '仅聚焦' : '全显'}
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
            {rosterRows.map((row) => {
              const orderIconPath = getOrderIconPath(row.liveRank);
              const visible = visibleRaceTrackFrameOrderSet.has(row.frameOrder);
              const selected = selectedHorse === row.frameOrder;
              const live = horseSnapshotByFrameOrder.get(row.frameOrder);

              return (
                <div
                  key={row.frameOrder}
                  className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 transition-colors ${
                    selected
                      ? 'border-emerald-300 bg-emerald-50/85'
                      : 'border-slate-200/70 bg-white hover:border-slate-300 hover:bg-slate-50/80'
                  } ${visible ? '' : 'opacity-50'}`}
                >
                  <button
                    type="button"
                    onClick={() => selectHorse(row.frameOrder)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {/* Unboxed Character Portrait — Ears Stay Free! */}
                    <span className="flex h-9 w-9 flex-none items-center justify-center">
                      {iconPathByFrameOrder[row.frameOrder] ? (
                        <AssetIcon
                          path={iconPathByFrameOrder[row.frameOrder]!}
                          alt={row.name}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded-full text-caption font-bold text-white"
                          style={{ backgroundColor: row.color }}
                        >
                          {row.frameOrder + 1}
                        </span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="truncate text-caption font-semibold text-slate-900">
                          {row.name}
                        </span>
                      </div>
                      {live ? (
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] tabular-nums text-slate-500">
                          <span>{live.speed.toFixed(1)}m/s</span>
                          <span>·</span>
                          <span>{live.hp.toFixed(0)}HP</span>
                        </div>
                      ) : null}
                    </div>
                    <div className="flex h-5 w-8 flex-none items-center justify-end">
                      {orderIconPath ? (
                        <AssetIcon
                          path={orderIconPath}
                          alt={`第${row.liveRank}名`}
                          className="h-4 w-8 object-contain"
                        />
                      ) : (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-700">
                          #{row.liveRank}
                        </span>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={
                      visible ? `隐藏 ${row.name}` : `显示 ${row.name}`
                    }
                    title={visible ? '隐藏轨迹与位置' : '显示轨迹与位置'}
                    onClick={() =>
                      toggleRaceTrackFrameOrderVisibility(row.frameOrder)
                    }
                    className={`flex h-7 w-7 flex-none items-center justify-center rounded-lg transition-colors ${
                      visible
                        ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                        : 'bg-slate-100 text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    {visible ? (
                      <Eye size={14} aria-hidden="true" />
                    ) : (
                      <EyeOff size={14} aria-hidden="true" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
