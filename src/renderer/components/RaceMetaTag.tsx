/* eslint-disable jsx-a11y/no-static-element-interactions */
/* eslint-disable jsx-a11y/click-events-have-key-events */
import { useEffect, useState } from 'react';
import {
  CloudSun,
  Footprints,
  HelpCircle,
  Loader2,
  Sprout,
  Trophy,
  Users,
} from 'lucide-react';
import log from 'electron-log';
import { RaceInstance_GroundType } from 'umdb/data_pb';
import { loadUMDB, UMDB } from '../utils/umdb';

const seasonLabels: Record<number, string> = {
  1: '春',
  2: '夏',
  3: '秋',
  4: '冬',
};

const weatherLabels: Record<number, string> = {
  1: '晴',
  2: '阴',
  3: '雨',
  4: '雪',
};

const groundConditionMeta: Record<
  number,
  { label: string; badgeClass: string }
> = {
  1: {
    label: '良',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  },
  2: {
    label: '稍重',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
  },
  3: {
    label: '重',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200/80',
  },
  4: {
    label: '不良',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
  },
};

const seasonColors: Record<number, string> = {
  1: 'bg-pink-50 text-pink-700 border-pink-200/75',
  2: 'bg-emerald-50 text-emerald-700 border-emerald-200/75',
  3: 'bg-amber-50 text-amber-800 border-amber-200/75',
  4: 'bg-sky-50 text-sky-700 border-sky-200/75',
};

export interface RaceMetaInfo {
  race_instance_id: number;
  season: number;
  weather: number;
  ground_condition: number;
  random_seed: number;
  entry_num?: number | null;
  current_entry_num?: number | null;
  [key: string]: unknown;
}

export default function RaceMetaTag({
  meta: propsMeta,
  onClick,
}: {
  meta: RaceMetaInfo;
  onClick?: () => void;
}) {
  const [ready, setReady] = useState(Boolean(UMDB.data));

  const defaultMeta: RaceMetaInfo = {
    race_instance_id: 1001,
    season: 1,
    weather: 1,
    ground_condition: 1,
    random_seed: 0,
    entry_num: 18,
    current_entry_num: 18,
  };

  const meta = propsMeta || defaultMeta;

  useEffect(() => {
    if (UMDB.data) {
      setReady(true);
      return;
    }
    loadUMDB()
      .then(() => setReady(true))
      .catch((err) => {
        log.error('UMDB load failed:', err);
      });
  }, []);

  const instance = ready ? UMDB.raceInstances[meta.race_instance_id] : null;
  const raceName =
    instance?.name ??
    (meta.race_instance_id === undefined
      ? '自定义赛事'
      : `未知赛事 (${meta.race_instance_id})`);
  const distance = instance?.distance ?? 0;

  const isTurf = instance?.groundType === RaceInstance_GroundType.TURF;
  const isDirt = instance?.groundType === RaceInstance_GroundType.DIRT;

  let SurfaceIcon = HelpCircle;
  let surfaceText = '未知';
  let surfaceStyle = 'text-slate-600 bg-slate-100 border-slate-200';

  if (isTurf) {
    SurfaceIcon = Sprout;
    surfaceText = '草地';
    surfaceStyle = 'text-emerald-800 bg-emerald-50 border-emerald-200/80';
  } else if (isDirt) {
    SurfaceIcon = Footprints;
    surfaceText = '泥地';
    surfaceStyle = 'text-amber-800 bg-amber-50 border-amber-200/80';
  }

  const season = seasonLabels[meta.season] ?? '-';
  const weather = weatherLabels[meta.weather] ?? '-';
  const groundCondition = groundConditionMeta[meta.ground_condition ?? -1] ?? {
    label: '-',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  };
  const current = meta.current_entry_num;
  const max = meta.entry_num;
  let entryText = '未知';

  if (current !== undefined && current !== null && current !== -1) {
    entryText =
      max !== undefined && max !== null && max > 0
        ? `${current}/${max}`
        : `${current}`;
  } else if (max) {
    entryText = `${max}`;
  }

  const seasonClass =
    seasonColors[meta.season] || 'bg-slate-100 text-slate-600 border-slate-200';

  if (!ready) {
    return (
      <div className="flex h-32 w-full flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/80 sm:w-60">
        <Loader2 size={18} className="mb-1.5 animate-spin text-slate-400" />
        <span className="text-caption text-slate-500">读取赛事…</span>
      </div>
    );
  }

  return (
    <div
      className={`flex w-full select-none flex-col justify-between rounded-xl border border-slate-200/85 bg-slate-50/65 p-3 transition-colors sm:w-60 ${
        onClick
          ? 'cursor-pointer hover:border-emerald-300 hover:bg-emerald-50/30'
          : ''
      }`}
      title={
        meta.random_seed != null
          ? `${raceName} · Seed ${meta.random_seed}`
          : raceName
      }
      onClick={(e) => {
        if (onClick) {
          e.stopPropagation();
          onClick();
        }
      }}
    >
      <div className="flex items-start gap-2">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${seasonClass}`}
        >
          <Trophy size={14} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-data font-bold leading-snug text-slate-900">
            {raceName}
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-caption tabular-nums">
        <span
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${surfaceStyle}`}
        >
          <SurfaceIcon size={12} aria-hidden="true" />
          <span>{surfaceText}</span>
          {distance > 0 ? <span>{distance}m</span> : null}
        </span>
        <span
          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-semibold ${groundCondition.badgeClass}`}
          title="场地状况"
        >
          {groundCondition.label}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/65 pt-2 text-caption tabular-nums text-slate-600">
        <span className="inline-flex items-center gap-1">
          <CloudSun size={12} aria-hidden="true" className="text-slate-400" />
          {season} · {weather}
        </span>
        <span
          className="inline-flex items-center gap-1 text-slate-500"
          title="参赛人数"
        >
          <Users size={12} aria-hidden="true" />
          {entryText}
        </span>
      </div>
    </div>
  );
}
