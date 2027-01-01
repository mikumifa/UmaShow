import { type CSSProperties, useState } from 'react';
import { useMonteCarloRecommendation } from 'renderer/components/MonteCarloProvider';
import {
  rankRecommendationActions,
  recommendationDeltaLabel,
  type RankedRecommendation,
} from 'renderer/components/RecommendationRank';
import {
  Globe2,
  Users,
  Activity,
  Maximize,
  Minimize,
  Coffee,
  Footprints,
  Flag,
  Star,
  Trophy,
  Hospital,
} from 'lucide-react';
import { uafColor } from 'constant/uaf';
import { getUafSportIconPath } from 'constant/uafIcons';
import UafStatus, {
  matchesUafBoard,
  UafAdvice,
  uafTrainingPreview,
} from 'renderer/components/scenarios/uaf/UafStatus';
import {
  COMMAND_TARGET_TYPE_MAP,
  type ArcRivalInfo,
  type CharInfo,
  type TrainingCommand,
} from 'types/gameTypes';
import {
  getArcSelectionEffectIconPath,
  formatArcSelectionEffect,
} from 'constant/arc';
import {
  arcTrainingPreview,
  getStatConfig,
} from 'renderer/components/TrainingCard';
import PartnerBondCard from 'renderer/components/monitor/PartnerBondCard';
import { VitalPanel } from 'renderer/components/monitor/SharedSections';
import { buildEventDetailRows } from 'renderer/components/EventDetailRow';
import { requiredArcPotentialPurchaseReminders } from 'renderer/utils/arcRecommendation';
import { UMDB } from 'renderer/utils/umdb';
import assetUrl from 'renderer/utils/assetUrl';
import TrainingEvent from './TrainingEvent';
import { useUafEventRecommendation } from './useUafEventRecommendation';

const labels = ['速', '耐', '力', '毅', '智'];
const colors = ['#1965ac', '#b12d54', '#9e5100', '#9d366e', '#14715a'];
const tabs = [
  ['训练', Activity],
  ['成员', Globe2],
  ['羁绊与技能', Users],
] as const;
const target = (cmd: TrainingCommand) => COMMAND_TARGET_TYPE_MAP[cmd.commandId];
const signed = (value: number) => (value > 0 ? '+' + value : String(value));

function CurrentReward({ rival }: { rival: ArcRivalInfo }) {
  const reward = rival.selectionEffects
    .slice()
    .sort((a, b) => a.effectNum - b.effectNum)[0];
  const icon = reward && getArcSelectionEffectIconPath(reward.effectGroupId);
  if (!icon) return null;
  return (
    <img
      className="us-reward"
      src={icon}
      alt={formatArcSelectionEffect(reward.effectGroupId, reward.effectValue)}
    />
  );
}

function Gauge({
  value,
  preview = value,
}: {
  value: number;
  preview?: number;
}) {
  return (
    <span
      className="us-gauge"
      aria-label={`群星槽 ${value}${preview !== value ? ' → ' + preview : ''}`}
    >
      {[1, 2, 3].map((n) => (
        <i
          key={n}
          className={n <= value ? 'filled' : n <= preview ? 'next' : ''}
        />
      ))}
    </span>
  );
}

function TeamCharge({
  info,
  rows,
  expanded = false,
}: {
  info: CharInfo;
  rows: TrainingCommand[];
  expanded?: boolean;
}) {
  const arc = info.arcData;
  if (!arc?.rivals.length) return null;
  const byPosition = new Map(
    arc.evaluationInfo.map(({ targetId, charaId }) => [targetId, charaId]),
  );
  const locations = new Map<number, number>();
  rows.forEach((cmd) => {
    cmd.trainingPartners.forEach((pos) => {
      const partner = info.partnerStats.find((p) => p.position === pos);
      const id =
        byPosition.get(pos) ??
        (pos >= 1000
          ? pos
          : (partner?.charaId ??
            UMDB.supportCards[partner?.supportCardId ?? 0]?.charaId));
      if (id) locations.set(id, target(cmd) - 1);
    });
  });
  // Match the roster in ArcStatusBar. Guest runners without an effect
  // rotation cannot be charged.
  const members = arc.rivals.filter(
    (rival) => rival.selectionEffects.length > 0,
  );
  if (!members.length) return null;
  const selection = new Map(
    arc.selectionInfo?.rivals.map((r, i) => [r.charaId, i]),
  );
  const locked = new Set(arc.rivalBoostBlockedCharaIds);
  members.sort((a, b) => {
    if (expanded) {
      const order =
        (selection.get(a.charaId) ?? members.length) -
        (selection.get(b.charaId) ?? members.length);
      if (order) return order;
    }
    return b.rivalBoost - a.rivalBoost;
  });
  return (
    <section
      className={expanded ? 'us-team us-members' : 'us-team'}
      aria-label="全员群星槽"
      style={{ '--members': members.length } as CSSProperties}
    >
      {members.map((rival) => {
        const location =
          locations.get(rival.charaId) ??
          COMMAND_TARGET_TYPE_MAP[rival.commandId] - 1;
        const selected = selection.has(rival.charaId);
        return (
          <span
            key={rival.charaId}
            className={rival.rivalBoost >= 3 ? 'is-charged' : undefined}
            data-selected={(expanded && selected) || undefined}
          >
            <span className="us-team-face">
              <img
                src={assetUrl(UMDB.charaIconPath(rival.charaId))}
                alt={UMDB.charaName(rival.charaId)}
              />
              {labels[location] && (
                <b style={{ background: colors[location] }}>
                  {labels[location]}
                </b>
              )}
              <CurrentReward rival={rival} />
              {expanded && selected && (
                <em>{arc.selectionInfo?.isSpecialMatch ? 'SSS' : 'SS'}</em>
              )}
            </span>
            <Gauge value={rival.rivalBoost} />
            {expanded && (
              <strong>
                {arc.allRivalBoostBlocked || locked.has(rival.charaId)
                  ? '锁定 · '
                  : ''}
                {UMDB.charaName(rival.charaId)}
              </strong>
            )}
          </span>
        );
      })}
      {expanded && (
        <div className="us-card" aria-label="伙伴充电统计">
          {[3, 2, 1, 0].map((n) => (
            <span key={n}>
              {n === 3 ? '满槽' : n + ' 格'}
              <b>{members.filter((r) => r.rivalBoost === n).length} 人</b>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function Score({ item }: { item: RankedRecommendation }) {
  return (
    <div className="us-score">
      <b>#{item.rank}</b>
      {item.isBest && (
        <strong>
          <Star size={12} fill="currentColor" />
          推荐
        </strong>
      )}
      <span>{Math.round(item.action.scoreMean)} 分</span>
      {!item.isBest && <small>{recommendationDeltaLabel(item.action)}</small>}
    </div>
  );
}

// L'Arc actions 0–4 are training and 5 is the match shown on the members tab.
const activityIcons = [Coffee, Users, Footprints, Flag] as const;

function OtherActions({
  items,
  searches,
  uaf,
}: {
  items: RankedRecommendation[];
  searches: string;
  uaf: boolean;
}) {
  const first = uaf ? 5 : 6;
  const icons = uaf ? [Coffee, Footprints, Flag, Hospital] : activityIcons;
  const activities = items.filter(
    ({ action }) =>
      action.train >= first && action.train < first + icons.length,
  );
  if (!activities.length) return null;
  return (
    <section
      aria-label="其他行动"
      className={`us-card us-alternatives${activities.some((r) => r.isBest) ? ' is-best' : ''}`}
      style={{ '--alt-count': activities.length } as CSSProperties}
    >
      <h3>
        其他行动
        {searches && <small className="us-search-count">{searches}</small>}
      </h3>
      {activities.map((item) => {
        const Icon = icons[item.action.train - first];
        return (
          <div key={item.action.id} className={item.isBest ? 'is-best' : ''}>
            <b>
              <Icon size={14} />
              <span>{item.action.label}</span>
            </b>
            <Score item={item} />
          </div>
        );
      })}
    </section>
  );
}

function TrainingCard({
  info,
  cmd,
  recommendation,
}: {
  info: CharInfo;
  cmd: TrainingCommand;
  recommendation?: RankedRecommendation;
}) {
  const stat = getStatConfig(target(cmd));
  const { getArcCharaId, getArcGaugeState, isTagTrainingPartner } =
    arcTrainingPreview(cmd, info.partnerStats, info.arcData);
  const extra = (info.uafData ?? info.arcData)?.commandInfo.find(
    (a) => a.commandId === cmd.commandId,
  );
  const sport = uafColor(cmd.commandId);
  const uaf =
    info.uafData && uafTrainingPreview(info.uafData, cmd, info.commands);
  const gains = [1, 2, 3, 4, 5, 30, 10].map((id) => {
    const base = cmd.params
      .filter((p) => p.targetType === id)
      .reduce((n, p) => n + p.value, 0);
    const bonus =
      extra?.params
        .filter((p) => p.targetType === id)
        .reduce((n, p) => n + p.value, 0) ?? 0;
    return { id, base, bonus, value: base + bonus };
  });
  const total = gains.slice(0, 5).reduce((n, p) => n + p.value, 0);
  const charge = cmd.trainingPartners.reduce(
    (n, p) => n + (getArcGaugeState(p)?.gain ?? 0),
    0,
  );
  const full = cmd.trainingPartners.filter((pos) => {
    const gauge = getArcGaugeState(pos);
    return gauge && gauge.gain > 0 && gauge.preview === 3;
  }).length;
  const disabled = cmd.isEnable === 0;
  const best = !disabled && recommendation?.isBest;
  const failureRate = cmd.failureRate ?? 0;
  return (
    <section
      className={`us-card us-training${best ? ' is-best' : ''}`}
      data-sport={sport || undefined}
      aria-label={`${stat.label}训练${best ? ' · 推荐' : ''}`}
      style={
        sport
          ? undefined
          : ({ '--stat': colors[target(cmd) - 1] } as CSSProperties)
      }
    >
      <div className="us-training-top">
        <div className="us-train-head">
          <b className="us-stat-title">
            {sport ? (
              <img
                src={getUafSportIconPath(cmd.commandId)}
                className="us-uaf-icon"
                alt=""
              />
            ) : (
              <stat.icon size={21} />
            )}
            <span className="us-card-label">{stat.label}</span>
            <span className="us-row-label">{labels[target(cmd) - 1]}</span>
            <small>Lv{cmd.level}</small>
          </b>
          {recommendation && !disabled && (
            <span
              className={`us-row-label us-rank${best ? ' is-best' : ''}`}
            >
              {best ? (
                <>
                  ★ 推荐 <em>{Math.round(recommendation.action.scoreMean)}</em>
                </>
              ) : (
                <>
                  #{recommendation.rank}{' '}
                  <em>{recommendationDeltaLabel(recommendation.action)}</em>
                </>
              )}
            </span>
          )}
          {disabled ? (
            <span className="us-disabled-tag">不可用</span>
          ) : (
            <span
              className={
                failureRate >= 20
                  ? 'us-fail us-cost'
                  : failureRate > 0
                    ? 'us-fail'
                    : 'us-fail is-zero'
              }
            >
              失败 {failureRate}%
            </span>
          )}
        </div>
        {!disabled && (
          <div className="us-totals">
            <strong>
              {sport && recommendation?.action.xiangtanType ? '换前' : '总'}{' '}
              {signed(total)}
            </strong>
            {uaf && (
              <>
                <span>{uaf.links} 连</span>
                <span>竞技 +{uaf.gain}</span>
              </>
            )}
            {!uaf && !sport && (
              <>
                <span>充电 +{charge}</span>
                <span>充满 +{full}</span>
              </>
            )}
          </div>
        )}
      </div>
      <div className="us-train-body">
        {!disabled && (
          <div className="us-gains">
            {gains
              .filter((g) => g.value || g.bonus)
              .map(({ id, base, bonus, value }) => (
                <span key={id} className={id === 10 ? 'us-vital' : undefined}>
                  <span className="us-row-label">
                    {labels[id - 1] || (id === 10 ? '体' : '技')}
                  </span>
                  <span className="us-card-label">
                    {id === 30 ? '技能 Pt' : getStatConfig(id).label}
                  </span>
                  {bonus !== 0 && (
                    <small>
                      ({base}
                      <em>{signed(bonus)}</em>)
                    </small>
                  )}
                  <b className={value < 0 ? 'us-cost' : 'us-gain'}>
                    {signed(value)}
                  </b>
                </span>
              ))}
          </div>
        )}
        <div className="us-partners">
          {cmd.trainingPartners.map((pos) => {
            const partner = info.partnerStats.find((p) => p.position === pos);
            const gauge = getArcGaugeState(pos);
            const id =
              getArcCharaId(pos) ??
              partner?.charaId ??
              UMDB.supportCards[partner?.supportCardId ?? 0]?.charaId;
            const path = (id && UMDB.charaIconPath(id)) || partner?.charaPath;
            const bond =
              partner && (partner.supportCardId || pos < 1000)
                ? partner.evaluation
                : undefined;
            return (
              <span className="us-partner" key={pos}>
                <span
                  className={
                    isTagTrainingPartner(pos) ? 'us-face is-rainbow' : 'us-face'
                  }
                >
                  {path ? (
                    <img
                      src={assetUrl(path)}
                      alt={id ? UMDB.charaName(id) : '伙伴'}
                    />
                  ) : (
                    pos
                  )}
                  {cmd.tipsPartners.includes(pos) && <i>!</i>}
                  {gauge && <CurrentReward rival={gauge.arcRival} />}
                </span>
                {bond != null && <b>{bond}</b>}
                {gauge && (
                  <Gauge
                    value={gauge.arcRival.rivalBoost}
                    preview={gauge.preview}
                  />
                )}
              </span>
            );
          })}
        </div>
      </div>
      {uaf && recommendation && !disabled && (
        <UafAdvice action={recommendation.action} stats={info.stats} compact />
      )}
      {recommendation && !disabled && <Score item={recommendation} />}
    </section>
  );
}

export default function TrainingMonitor({
  info,
  fullscreen,
  toggle,
  connected,
}: {
  info: CharInfo;
  fullscreen: boolean;
  toggle: () => void;
  connected: boolean;
}) {
  const [tab, setTab] = useState(0);
  const {
    settings,
    busy,
    refining,
    refinementStatus,
    result,
    error,
    capturedState,
  } = useMonteCarloRecommendation();
  const calculating = busy && !refining;
  const searches =
    refining && refinementStatus
      ? `${refinementStatus.totalSearches.toLocaleString('zh-CN')} 次`
      : '';
  const {
    gameStats: { turn },
    arcData: arc,
  } = info;
  const uaf = info.scenarioType === 'uaf';
  const current = uaf
    ? matchesUafBoard(info, capturedState)
    : !capturedState || capturedState.scenarioId === 6;
  const eventAdvice = useUafEventRecommendation(info);
  const events =
    tab === 0
      ? buildEventDetailRows(
          info.gameEvents,
          info.eventDetails,
          eventAdvice,
          settings.enabled,
        )
      : [];
  const ranked =
    settings.enabled && current && !calculating && !error
      ? rankRecommendationActions(result)
      : [];
  const best = ranked.find((r) => r.isBest);
  const reminders = arc ? requiredArcPotentialPurchaseReminders(arc, turn) : [];
  const rows = info.commands
    .filter((c) => target(c) >= 1 && target(c) <= 5)
    .sort((a, b) => target(a) - target(b));

  // Only show the top advice banner when calculating, on error, or when the
  // winning action isn't highlighted among the visible training/other cards
  // (e.g. L'Arc SS/SSS match or no training rows yet).
  const bestVisibleInGrid = Boolean(
    best &&
      (best.action.train < 5
        ? rows.some((cmd) => target(cmd) - 1 === best.action.train && cmd.isEnable !== 0)
        : uaf
          ? best.action.train >= 5 && best.action.train < 9
          : best.action.train >= 6 && best.action.train < 10),
  );
  const showAdviceBanner = Boolean(
    settings.enabled &&
      current &&
      (calculating || error || (result?.ok && !bestVisibleInGrid)),
  );

  return (
    <div
      className={`us-monitor us-arc-monitor${tab === 0 ? ' us-training-page' : ''}`}
    >
      <div className="us-tabs">
        {tabs.map(([name, Icon], index) => (
          <button
            type="button"
            key={name}
            aria-pressed={tab === index}
            onClick={() => setTab(index)}
          >
            {uaf && index === 1 ? <Trophy size={15} /> : <Icon size={15} />}
            {uaf && index === 1 ? '竞技' : name}
          </button>
        ))}
        <button
          type="button"
          aria-label={fullscreen ? '退出全屏' : '全屏监控'}
          onClick={toggle}
        >
          {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
          <span>{fullscreen ? '退出全屏' : '全屏监控'}</span>
        </button>
      </div>
      {!connected && <p className="us-notice">连接已断开 · 显示上次数据</p>}
      {tab === 0 && (
        <>
          {events.length > 0 && (
            <div className="us-events">
              {events.map((row) => (
                <TrainingEvent key={row.uafEventId || row.eventId} row={row} />
              ))}
            </div>
          )}
          {uaf ? (
            <UafStatus info={info} compact />
          ) : (
            <TeamCharge info={info} rows={rows} />
          )}
          {showAdviceBanner && (
            <p className="us-advice" role="status">
              {calculating
                ? '正在计算推荐…'
                : error ||
                  `推荐 · ${result?.bestAction ?? best?.action.label}  ${Math.round(result?.predictedScore ?? best?.action.scoreMean ?? 0)} 分`}
              {searches && (
                <small className="us-search-count">{searches}</small>
              )}
            </p>
          )}
          {reminders.map((r) => (
            <p key={r.label} className="us-notice">
              {r.label} · {r.purchases.map((p) => p.name).join('、')}
            </p>
          ))}
          <div className="us-choices">
            {rows.map((cmd) => (
              <TrainingCard
                key={cmd.commandId}
                info={info}
                cmd={cmd}
                recommendation={ranked.find(
                  ({ action }) => action.train === target(cmd) - 1,
                )}
              />
            ))}
            {!rows.length && <p className="us-hint">等待训练选项</p>}
            <OtherActions items={ranked} searches={searches} uaf={uaf} />
          </div>
        </>
      )}
      {tab === 1 && uaf && <UafStatus info={info} />}
      {tab === 1 &&
        !uaf &&
        (arc?.rivals.some((rival) => rival.selectionEffects.length) ? (
          <TeamCharge info={info} rows={rows} expanded />
        ) : (
          <p className="us-hint">等待凯旋门剧本数据</p>
        ))}
      {tab === 2 && (
        <>
          <PartnerBondCard partnerStats={info.partnerStats} />
          <VitalPanel charInfo={info} showVital={false} />
        </>
      )}
    </div>
  );
}
