/* eslint-disable jsx-a11y/click-events-have-key-events */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Trash2,
  Square,
  CheckSquare,
  Trophy,
  Clock,
  Plus,
  X,
  BarChart3,
  Play,
  FolderArchive,
  ChevronRight,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { RaceArchive, RaceRecord } from 'types/gameTypes';
import RaceMetaTag from 'renderer/components/RaceMetaTag';
import AssetIcon from 'renderer/components/trainingHistory/AssetIcon';
import RacePageLayout, {
  raceHeaderButtonClass,
} from 'renderer/components/RacePageLayout';
import { loadUMDB, UMDB } from 'renderer/utils/umdb';
import { deserializeFromBase64 } from 'umdb/RaceDataParser';
import * as UMDatabaseUtils from 'umdb/UMDatabaseUtils';

const fallbackArchives: RaceArchive[] = [
  {
    id: 'default',
    name: '默认',
    createdAt: 0,
  },
];

function archiveNameKey(name: string) {
  return String(name ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('zh-CN');
}

function getHorseRank(horse: Record<string, unknown>, fallbackIndex: number) {
  const rankFields = [
    horse.rank,
    horse.result_rank,
    horse.final_rank,
    horse.frame_order,
  ];
  const rank = rankFields
    .map((value) => Number(value))
    .find((value) => Number.isFinite(value) && value > 0);
  if (rank != null) return rank;
  return fallbackIndex + 1;
}

function getHorseFinishRank(
  horse: Record<string, unknown>,
  finishOrderByFrameOrder?: Map<number, number>,
  fallbackIndex = 0,
) {
  const frameOrder = Number(horse.frame_order);
  if (
    finishOrderByFrameOrder &&
    Number.isFinite(frameOrder) &&
    frameOrder > 0
  ) {
    const finishOrder = finishOrderByFrameOrder.get(frameOrder - 1);
    if (
      finishOrder != null &&
      Number.isFinite(finishOrder) &&
      finishOrder >= 0
    ) {
      return finishOrder + 1;
    }
  }

  return getHorseRank(horse, fallbackIndex);
}

function getHorseIconPath(horse: Record<string, unknown>) {
  const charaId = Number(horse.chara_id);
  const raceDressId = Number(horse.race_dress_id);
  if (!Number.isFinite(charaId) || !Number.isFinite(raceDressId))
    return undefined;
  return `trained_chr_icon/${charaId}_${raceDressId}.png`;
}

function getOrderIconPath(rank: number) {
  if (!Number.isFinite(rank) || rank <= 0 || rank > 20) return undefined;
  return `order/utx_txt_order_s_${String(rank - 1).padStart(2, '0')}.png`;
}

function getHorseDisplayName(horse: Record<string, unknown>) {
  const charaId = Number(horse.chara_id);
  const cardId = Number(horse.card_id);
  const charaName = Number.isFinite(charaId)
    ? UMDB.charas[charaId]?.name
    : undefined;
  const cardName = Number.isFinite(cardId)
    ? UMDB.cards[cardId]?.name
    : undefined;
  return (
    charaName ??
    cardName ??
    String(
      horse.owner_trainer_name ??
        horse.trainer_name ??
        horse.viewer_id ??
        '未知',
    )
  );
}

function getHorseOwnerName(horse: Record<string, unknown>) {
  const ownerName = String(horse.owner_trainer_name ?? '').trim();
  if (ownerName) return ownerName;

  const trainerName = String(horse.trainer_name ?? '').trim();
  if (trainerName) return trainerName;

  return 'NPC';
}

function horseNumberField(horse: Record<string, unknown>, key: string) {
  const value = Number(horse[key]);
  return Number.isFinite(value) ? value : undefined;
}

function properRank(value: unknown) {
  const rank = Number(value);
  return Number.isFinite(rank)
    ? (UMDatabaseUtils.charaProperLabels[rank] ?? '-')
    : '-';
}

function valueTone(value: string | number) {
  if (typeof value === 'number') {
    if (value >= 1200) return 'text-blue-700';
    if (value >= 1000) return 'text-indigo-700';
    if (value >= 800) return 'text-emerald-700';
    if (value >= 600) return 'text-amber-700';
    return 'text-gray-700';
  }

  const properTone: Record<string, string> = {
    S: 'text-yellow-700',
    A: 'text-orange-600',
    B: 'text-amber-600',
    C: 'text-lime-700',
    D: 'text-green-700',
    E: 'text-teal-700',
    F: 'text-sky-700',
    G: 'text-gray-500',
  };
  return properTone[value] ?? 'text-gray-700';
}

function valueBadgeTone(value: string | number) {
  if (value === 'S') return 'bg-yellow-50 ring-1 ring-yellow-200';
  if (value === 'A') return 'bg-orange-50 ring-1 ring-orange-200';
  if (value === 'B') return 'bg-amber-50 ring-1 ring-amber-200';
  if (value === 'C') return 'bg-lime-50 ring-1 ring-lime-200';
  if (value === 'D') return 'bg-green-50 ring-1 ring-green-200';
  if (value === 'E') return 'bg-teal-50 ring-1 ring-teal-200';
  if (value === 'F') return 'bg-sky-50 ring-1 ring-sky-200';
  if (typeof value === 'number' && value >= 1000)
    return 'bg-blue-50 ring-1 ring-blue-200';
  return 'bg-white';
}

function HoverStatPill({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-gray-100 px-1.5 py-0.5">
      <span className="text-gray-500">{label}</span>
      <span
        className={`rounded px-1 font-mono font-semibold ${valueTone(
          value,
        )} ${valueBadgeTone(value)}`}
      >
        {value}
      </span>
    </span>
  );
}

function HorseHoverCard({
  horse,
  iconPath,
}: {
  horse: Record<string, unknown>;
  iconPath?: string;
}) {
  const title = getHorseDisplayName(horse);
  const ownerName = getHorseOwnerName(horse);
  const statusItems = [
    { label: '速', value: horseNumberField(horse, 'speed') ?? '-' },
    { label: '耐', value: horseNumberField(horse, 'stamina') ?? '-' },
    {
      label: '力',
      value:
        horseNumberField(horse, 'pow') ??
        horseNumberField(horse, 'power') ??
        '-',
    },
    { label: '根', value: horseNumberField(horse, 'guts') ?? '-' },
    { label: '智', value: horseNumberField(horse, 'wiz') ?? '-' },
  ];
  const properGroups = [
    {
      label: '距',
      items: [
        { label: '短', value: properRank(horse.proper_distance_short) },
        { label: '英', value: properRank(horse.proper_distance_mile) },
        { label: '中', value: properRank(horse.proper_distance_middle) },
        { label: '长', value: properRank(horse.proper_distance_long) },
      ],
    },
    {
      label: '脚',
      items: [
        { label: '逃', value: properRank(horse.proper_running_style_nige) },
        { label: '先', value: properRank(horse.proper_running_style_senko) },
        { label: '差', value: properRank(horse.proper_running_style_sashi) },
        { label: '追', value: properRank(horse.proper_running_style_oikomi) },
      ],
    },
    {
      label: '场',
      items: [
        { label: '草', value: properRank(horse.proper_ground_turf) },
        { label: '泥', value: properRank(horse.proper_ground_dirt) },
      ],
    },
  ];

  return (
    <div className="w-[320px] rounded-xl border border-slate-200/90 bg-white/98 p-3 text-left shadow-xl">
      <div className="flex items-center gap-2.5">
        <div className="flex h-12 w-12 flex-none items-center justify-center">
          {iconPath ? (
            <AssetIcon
              path={iconPath}
              alt={title}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-slate-200" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="truncate text-data font-semibold text-slate-900"
            title={title}
          >
            {title}
          </div>
          <div className="truncate text-caption text-slate-500">
            {ownerName}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1 text-caption">
            {statusItems.map((item) => (
              <HoverStatPill
                key={item.label}
                label={item.label}
                value={item.value}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-caption">
        {properGroups.map((group) => (
          <div key={group.label} className="flex items-center gap-1.5">
            <span className="w-4 text-slate-400">{group.label}</span>
            <div className="flex flex-wrap gap-1">
              {group.items.map((item) => (
                <HoverStatPill
                  key={`${group.label}-${item.label}`}
                  label={item.label}
                  value={item.value}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function RaceList() {
  const navigate = useNavigate();
  const location = useLocation();
  const initialArchiveId =
    (location.state as { archiveId?: string } | null)?.archiveId ?? 'default';
  const [items, setItems] = useState<RaceRecord[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [archives, setArchives] = useState<RaceArchive[]>([]);
  const [activeArchiveId, setActiveArchiveId] = useState(initialArchiveId);
  const [targetArchiveId, setTargetArchiveId] = useState('default');
  const [newArchiveName, setNewArchiveName] = useState('');
  const [showCreateArchive, setShowCreateArchive] = useState(false);
  const [showArchiveTarget, setShowArchiveTarget] = useState(false);
  const [umdbReady, setUmdbReady] = useState(false);
  const [hoveredHorsePreview, setHoveredHorsePreview] = useState<{
    horse: Record<string, unknown>;
    iconPath?: string;
    left: number;
    top: number;
    placeBelow: boolean;
  } | null>(null);

  const archiveNameById = new Map(
    archives.map((archive) => [archive.id, archive.name]),
  );
  const finishOrderMapByFilename = useMemo(() => {
    const map = new Map<string, Map<number, number>>();

    items.forEach((item) => {
      if (!item.scenario) return;
      try {
        const raceData = deserializeFromBase64(item.scenario.trim());
        map.set(
          item.filename,
          new Map(
            raceData.horseResult.map((result, frameOrder) => [
              frameOrder,
              result.finishOrder ?? frameOrder,
            ]),
          ),
        );
      } catch {
        // Ignore malformed scenario so the rest of the list still renders.
      }
    });

    return map;
  }, [items]);

  /** 加载比赛文件列表 */
  const loadFiles = useCallback(async () => {
    const list = await window.electron.race.list(activeArchiveId);
    setItems((list ?? []) as any[]);
  }, [activeArchiveId]);

  const loadArchives = useCallback(async () => {
    try {
      const config = await window.electron.race.archives();
      setArchives(config.archives ?? fallbackArchives);
      setTargetArchiveId('default');
      setActiveArchiveId((prev) =>
        config.archives?.some((archive: RaceArchive) => archive.id === prev)
          ? prev
          : 'default',
      );
    } catch {
      setArchives(fallbackArchives);
      setTargetArchiveId('default');
    }
  }, []);

  useEffect(() => {
    loadArchives();
  }, [loadArchives]);

  useEffect(() => {
    const requestedArchiveId = (location.state as { archiveId?: string } | null)
      ?.archiveId;
    if (!requestedArchiveId) return;
    loadArchives()
      .then(() => {
        setActiveArchiveId(requestedArchiveId);
        setTargetArchiveId(requestedArchiveId);
        return undefined;
      })
      .catch(() => undefined);
  }, [loadArchives, location.state]);

  useEffect(() => {
    loadUMDB()
      .then(() => setUmdbReady(true))
      .catch(() => setUmdbReady(false));
  }, []);

  useEffect(() => {
    loadFiles();
    const unsubscribe = window.electron.packetListener.onNew(() => {
      loadArchives();
      loadFiles();
    });
    return () => unsubscribe?.();
  }, [loadArchives, loadFiles]);

  useEffect(() => {
    const unsubscribe = window.electron.race.onArchivesChanged(
      async ({ archiveId }) => {
        await loadArchives();
        if (archiveId) {
          setActiveArchiveId(archiveId);
          setTargetArchiveId(archiveId);
        }
      },
    );
    return () => unsubscribe?.();
  }, [loadArchives]);

  useEffect(() => {
    setSelected(new Set());
    setShowArchiveTarget(false);
  }, [activeArchiveId]);

  const toggle = (filename: string) => {
    setSelected((prev) => {
      const s = new Set(prev);
      if (s.has(filename)) s.delete(filename);
      else s.add(filename);
      return s;
    });
  };

  const toggleAll = () => {
    setSelected((prev) => {
      if (prev.size === items.length) return new Set();
      return new Set(items.map((i) => i.filename));
    });
  };

  const deleteSelected = async () => {
    if (!confirm(`确定删除 ${selected.size} 条记录？`)) return;
    await window.electron.race.delete([...selected]);
    setItems((prev) => prev.filter((i) => !selected.has(i.filename)));
    setSelected(new Set());
  };

  const createArchive = async () => {
    const name = newArchiveName.trim();
    if (!name) return;
    try {
      const config = await window.electron.race.createArchive(name);
      const nextArchives = config.archives ?? fallbackArchives;
      setArchives(nextArchives);
      const createdId =
        nextArchives.find(
          (archive: RaceArchive) =>
            archiveNameKey(archive.name) === archiveNameKey(name),
        )?.id ?? nextArchives[nextArchives.length - 1]?.id;
      setTargetArchiveId(createdId);
      setActiveArchiveId(createdId);
      setNewArchiveName('');
      setShowCreateArchive(false);
    } catch {
      alert('存档功能尚未在主进程注册，请重启应用后再试');
    }
  };

  const deleteArchive = async (archive: RaceArchive) => {
    if (archive.id === 'default') return;
    if (!confirm(`确定删除存档「${archive.name}」及其中所有比赛？`)) return;

    try {
      const config = await window.electron.race.deleteArchive(archive.id);
      setArchives(config.archives ?? fallbackArchives);
      setTargetArchiveId('default');
      setActiveArchiveId('default');
    } catch {
      alert('存档功能尚未在主进程注册，请重启应用后再试');
    }
  };

  const activateArchive = async (archiveId: string) => {
    setActiveArchiveId(archiveId);
    setTargetArchiveId(archiveId);
    setSelected(new Set());
  };

  const archiveSelected = async () => {
    if (selected.size === 0) return;
    try {
      await window.electron.race.assignArchive([...selected], targetArchiveId);
      await loadFiles();
      setSelected(new Set());
      setShowArchiveTarget(false);
    } catch {
      alert('存档功能尚未在主进程注册，请重启应用后再试');
    }
  };

  const enterRace = (
    item: RaceRecord,
    initialView: 'detail' | 'replay' = 'detail',
  ) => {
    if (!item.scenario) {
      alert('无可解析的 scenario 数据');
      return;
    }
    setHoveredHorsePreview(null);
    navigate('/race', {
      state: {
        scenario: item.scenario,
        horseInfo: JSON.stringify(item.horses ?? []),
        raceMetaInfo: item.raceMetaInfo,
        archiveId: activeArchiveId,
        initialView,
      },
    });
  };

  return (
    <RacePageLayout
      title="比赛记录"
      actions={
        <>
          <button
            type="button"
            onClick={() =>
              navigate('/race-stats', {
                state: { archiveId: activeArchiveId },
              })
            }
            className={raceHeaderButtonClass}
          >
            <BarChart3 size={16} />
            统计
          </button>
          <button
            type="button"
            onClick={toggleAll}
            className={raceHeaderButtonClass}
          >
            {selected.size === items.length && items.length > 0 ? (
              <CheckSquare size={18} className="text-blue-600" />
            ) : (
              <Square size={18} />
            )}
            全选
          </button>

          {selected.size > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowArchiveTarget((prev) => !prev)}
                className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-600 transition-colors hover:bg-blue-100"
              >
                归档所选 ({selected.size})
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-100"
              >
                <Trash2 size={16} />
                删除 ({selected.size})
              </button>
            </>
          )}
        </>
      }
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {archives.map((archive) => {
            const active = activeArchiveId === archive.id;
            return (
              <div
                key={archive.id}
                className={`inline-flex items-center rounded-xl border transition-colors ${
                  active
                    ? 'border-emerald-300 bg-emerald-50/90 text-emerald-800'
                    : 'border-transparent bg-white/75 text-slate-600 hover:border-slate-200 hover:bg-white hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    activateArchive(archive.id);
                  }}
                  className="px-3 py-1.5 text-label font-semibold"
                >
                  {archive.name}
                </button>
                {archive.id !== 'default' && (
                  <button
                    type="button"
                    onClick={() => deleteArchive(archive)}
                    className="mr-1 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-rose-600"
                    title="删除存档"
                    aria-label={`删除存档 ${archive.name}`}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setShowCreateArchive((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl border border-dashed border-slate-300 px-2.5 py-1.5 text-label font-medium text-slate-600 transition-colors hover:border-emerald-400 hover:bg-white hover:text-emerald-800"
          >
            <Plus size={14} />
            新建
          </button>
        </div>

        <span className="text-caption tabular-nums text-slate-500">
          {items.length} 场记录
        </span>
      </div>

      {showCreateArchive && (
        <div className="mb-3.5 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2.5 text-label shadow-sm">
          <input
            value={newArchiveName}
            onChange={(e) => setNewArchiveName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newArchiveName.trim()) {
                createArchive();
              }
            }}
            placeholder="新存档名称"
            className="w-48 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-label text-slate-800 placeholder:text-slate-400 focus:border-emerald-400 focus:bg-white"
          />
          <button
            type="button"
            onClick={createArchive}
            disabled={!newArchiveName.trim()}
            className="uma-clay-button-primary px-3 py-1.5 text-caption font-semibold disabled:cursor-not-allowed disabled:opacity-40"
          >
            创建
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCreateArchive(false);
              setNewArchiveName('');
            }}
            className="rounded-lg px-2.5 py-1.5 text-caption font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            取消
          </button>
        </div>
      )}

      {showArchiveTarget && selected.size > 0 && (
        <div className="mb-3.5 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3 py-2.5 text-label text-slate-700">
          <FolderArchive size={15} className="text-indigo-600" />
          <span>将 {selected.size} 条记录归档到</span>
          <select
            value={targetArchiveId}
            onChange={(e) => setTargetArchiveId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-label text-slate-800"
          >
            {archives.map((archive) => (
              <option key={archive.id} value={archive.id}>
                {archive.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={archiveSelected}
            className="uma-clay-button-primary px-3 py-1 text-caption font-semibold"
          >
            确认归档
          </button>
          <button
            type="button"
            onClick={() => setShowArchiveTarget(false)}
            className="rounded-lg px-2 py-1 text-caption text-slate-500 hover:bg-white hover:text-slate-800"
          >
            取消
          </button>
        </div>
      )}

      {/* 列表 */}
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {items.length === 0 && (
          <div className="uma-task-card flex flex-1 flex-col items-center justify-center py-20">
            <Trophy size={40} className="mb-3 text-slate-300" />
            <div className="text-data font-medium text-slate-500">
              暂无比赛记录
            </div>
          </div>
        )}

        {items.map((item) => {
          const created = new Date(item.createdAt).toLocaleString();
          const isSelected = selected.has(item.filename);
          const finishOrderByFrameOrder = finishOrderMapByFilename.get(
            item.filename,
          );
          const topHorses = (item.horses ?? [])
            .map((horse, index) => ({
              horse: horse as Record<string, unknown>,
              rank: getHorseFinishRank(
                horse as Record<string, unknown>,
                finishOrderByFrameOrder,
                index,
              ),
            }))
            .sort((left, right) => left.rank - right.rank);
          const archiveLabel =
            archiveNameById.get(item.archiveId ?? 'default') ?? '默认';

          return (
            <div
              key={item.filename}
              className={`uma-task-card group relative flex flex-col gap-3 p-3 transition-colors sm:flex-row sm:items-stretch ${
                isSelected
                  ? 'border-emerald-400 bg-emerald-50/20'
                  : 'hover:border-slate-300'
              }`}
              onMouseLeave={() => setHoveredHorsePreview(null)}
            >
              {/* 左侧：赛事元信息 */}
              <div className="shrink-0">
                <RaceMetaTag
                  meta={item.raceMetaInfo}
                  onClick={() => enterRace(item, 'detail')}
                />
              </div>

              {/* 右侧：名次条 + 底部元信息与操作 */}
              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-caption tabular-nums text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                      <Clock size={12} aria-hidden="true" />
                      {created}
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                      {archiveLabel}
                    </span>
                    <span
                      className="hidden max-w-[14rem] truncate text-slate-400 xl:inline"
                      title={item.filename}
                    >
                      {item.filename}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.scenario ? (
                      <button
                        type="button"
                        onClick={() => enterRace(item, 'replay')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-caption font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
                      >
                        <Play size={12} aria-hidden="true" />
                        回放
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => enterRace(item, 'detail')}
                      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-caption font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      详情
                      <ChevronRight size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={isSelected ? '取消选择' : '选择记录'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(item.filename);
                      }}
                      className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                    >
                      {isSelected ? (
                        <CheckSquare className="text-emerald-700" size={18} />
                      ) : (
                        <Square size={18} />
                      )}
                    </button>
                  </div>
                </div>

                {topHorses.length > 0 && (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => enterRace(item, 'detail')}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        enterRace(item, 'detail');
                      }
                    }}
                    className="cursor-pointer rounded-xl border border-slate-200/75 bg-slate-50/75 px-2.5 py-2 transition-colors hover:border-slate-300 hover:bg-slate-50"
                  >
                    <div className="flex flex-wrap gap-1.5">
                      {topHorses.map(({ horse, rank }) => (
                        <div
                          key={`${item.filename}-${rank}-${String(horse.viewer_id ?? '')}-${String(horse.card_id ?? '')}`}
                          className={`group/horse relative flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 ${
                            rank === 1
                              ? 'border-amber-200/90 bg-amber-50/80'
                              : 'border-slate-200/70 bg-white/90'
                          }`}
                          onMouseEnter={(event) => {
                            const rect =
                              event.currentTarget.getBoundingClientRect();
                            const placeBelow = rect.top < 240;
                            setHoveredHorsePreview({
                              horse,
                              iconPath: getHorseIconPath(horse),
                              left: Math.max(
                                12,
                                Math.min(rect.left, window.innerWidth - 332),
                              ),
                              top: placeBelow ? rect.bottom + 8 : rect.top - 8,
                              placeBelow,
                            });
                          }}
                          onMouseLeave={() => setHoveredHorsePreview(null)}
                        >
                          <div
                            className={`flex-none ${rank <= 3 ? 'w-9' : 'w-7'}`}
                          >
                            {getOrderIconPath(rank) ? (
                              <AssetIcon
                                path={getOrderIconPath(rank)!}
                                alt={`第${rank}名`}
                                className={`object-contain ${
                                  rank <= 3 ? 'h-4 w-9' : 'h-3.5 w-7'
                                }`}
                              />
                            ) : (
                              <div className="rounded bg-amber-100 px-1 py-0.5 text-center text-caption font-bold text-amber-800">
                                #{rank}
                              </div>
                            )}
                          </div>
                          <div className="flex h-7 w-7 flex-none items-center justify-center">
                            {getHorseIconPath(horse) ? (
                              <AssetIcon
                                path={getHorseIconPath(horse)!}
                                alt={
                                  umdbReady
                                    ? getHorseDisplayName(horse)
                                    : getHorseOwnerName(horse)
                                }
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <div className="h-5 w-5 rounded-full bg-slate-200" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="max-w-[7.5rem] truncate text-caption font-medium text-slate-800">
                              {getHorseOwnerName(horse)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {hoveredHorsePreview && (
        <div
          className="pointer-events-none fixed z-50"
          style={{
            left: hoveredHorsePreview.left,
            top: hoveredHorsePreview.top,
            transform: hoveredHorsePreview.placeBelow
              ? undefined
              : 'translateY(-100%)',
          }}
        >
          <HorseHoverCard
            horse={hoveredHorsePreview.horse}
            iconPath={hoveredHorsePreview.iconPath}
          />
        </div>
      )}
    </RacePageLayout>
  );
}
