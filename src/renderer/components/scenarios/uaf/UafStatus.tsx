import { type CSSProperties } from 'react';
import { Bot, Trophy } from 'lucide-react';
import {
  UAF_COMMAND_IDS,
  UAF_MEETS,
  UAF_SPORT_NAMES,
  uafColor,
  uafTarget,
  type UafData,
} from 'constant/uaf';
import {
  getUafSportIconPath,
  getUafStanceIconPath,
  UAF_ADVICE_ICON_PATH,
} from 'constant/uafIcons';
import type { CharInfo, TrainingCommand } from 'types/gameTypes';
import type {
  MonteCarloActionResult,
  MonteCarloCapturedState,
} from 'types/monteCarlo';
import { useMonteCarloRecommendation } from '../../MonteCarloProvider';
import './uaf.css';

const disciplines = [
  { name: '蓝', effect: '竞技等级越高，属性与技能点加成越高' },
  { name: '红', effect: '同色连携越多，主属性加成越高' },
  { name: '黄', effect: '提高启发出现率，单次最多两个启发' },
];
const attributes = ['速', '耐', '力', '毅', '智'];
const statKeys = ['speed', 'stamina', 'power', 'guts', 'wiz'] as const;

// The panel and the solver receive separate IPC events. In the interval
// between them, never suggest a consultation for the previous color layout.
export function matchesUafBoard(
  info: CharInfo,
  captured?: MonteCarloCapturedState | null,
) {
  if (captured?.scenarioId !== 7 || captured.turn + 1 !== info.gameStats.turn)
    return false;
  const uses = captured.state?.uaf_xiangtanRemain;
  if (uses != null && uses !== info.uafData?.consultations) return false;
  const colors = captured.state?.uaf_trainingColor;
  return (
    !Array.isArray(colors) ||
    info.commands.every(({ commandId }) => {
      const target = uafTarget(commandId);
      return !target || colors[target - 1] === uafColor(commandId);
    })
  );
}

function qualificationSummary(qualified: number) {
  if (qualified < 12) return `优胜差 ${12 - qualified}`;
  return qualified === 15 ? '全项达标' : `全胜还差 ${15 - qualified} 项`;
}

export function uafTrainingPreview(
  data: UafData,
  command: TrainingCommand,
  commands: TrainingCommand[],
) {
  const color = uafColor(command.commandId);
  const extra = data.commandInfo.find(
    (item) => item.commandId === command.commandId,
  );
  const enabled = commands.filter(
    (c) => c.isEnable !== 0 && uafColor(c.commandId),
  );
  const links = enabled.filter((c) => uafColor(c.commandId) === color);
  const gains = extra?.gains.length ? extra.gains : data.trainingGains;
  const linkedGains = gains
    .filter((g) => links.some((c) => c.commandId === g.commandId))
    .map((g) => ({
      ...g,
      gain: Math.max(0, Math.min(g.gain, 100 - (data.ranks[g.commandId] ?? 0))),
    }));
  return {
    links: links.length,
    gain: linkedGains.reduce((sum, item) => sum + item.gain, 0),
    linkedGains,
  };
}

function displayedGain(current: number, gain: number) {
  // UmaAi spends two internal points per displayed point beyond 1200.
  const beforeThreshold = Math.min(gain, Math.max(0, 1200 - current));
  return beforeThreshold + Math.floor((gain - beforeThreshold) / 2);
}

export function UafAdvice({
  action,
  stats,
  compact = false,
}: {
  action: MonteCarloActionResult;
  stats?: CharInfo['stats'];
  compact?: boolean;
}) {
  if (!action.xiangtanType) return null;
  const total = action.trainValue
    ?.slice(0, 5)
    .reduce(
      (n, gain, index) =>
        n + displayedGain(stats?.[statKeys[index]]?.value ?? 0, gain),
      0,
    );
  const rank = action.uafTrainLevelGain?.reduce((n, value) => n + value, 0);
  const swapLabel = action.label.split(' · ')[0];
  const cost = action.xiangtanType >= 7 ? 2 : 1;
  return (
    <div className="uaf-change">
      <img src={UAF_ADVICE_ICON_PATH} alt="" />
      <b>{swapLabel}</b>
      <span className="uaf-change-cost">用 {cost} 次</span>
      {total != null &&
        (compact ? (
          <strong>预计总 +{total}</strong>
        ) : (
          <small>
            <span>换色后预计 总 +{total}</span>
            {action.trainValue?.[5] != null && (
              <span>技 +{action.trainValue[5]}</span>
            )}
            {rank != null && <span>竞技 +{rank}</span>}
          </small>
        ))}
    </div>
  );
}

export default function UafStatus({
  info,
  compact = false,
  hovered,
}: {
  info: CharInfo;
  compact?: boolean;
  hovered?: number | null;
}) {
  const { settings, capturedState, result, error, busy, refining } =
    useMonteCarloRecommendation();
  const {
    uafData: data,
    gameStats: { turn },
    commands,
  } = info;
  if (!data || !Object.keys(data.ranks).length) {
    return <p className="uaf-wait">等待 UAF 竞技数据</p>;
  }
  const meet = UAF_MEETS.find(
    (entry, index) =>
      entry.turn >= turn &&
      !data.competitions.some((c) => c.type === index + 1 && c.state > 0),
  );
  const qualified = UAF_COMMAND_IDS.filter(
    (id) => meet && data.ranks[id] >= meet.rank,
  ).length;
  const wins = data.competitions.reduce((n, c) => n + c.wins.length, 0);
  const current = commands.filter(
    (c) => uafColor(c.commandId) && c.isEnable !== 0,
  );
  const selected = current.find((c) => c.commandId === hovered);
  const gains = selected
    ? uafTrainingPreview(data, selected, commands).linkedGains
    : data.trainingGains;
  const showAI = settings.enabled && matchesUafBoard(info, capturedState);
  const action =
    showAI && result?.ok
      ? result.actions?.find((item) => item.id === result.bestActionId)
      : undefined;
  return (
    <section
      className={`uaf-board${compact ? ' uaf-compact' : ''}`}
      aria-label="UAF 竞技进度"
    >
      <div className="uaf-title">
        <Trophy size={15} />
        {meet ? (
          <>
            <b>{compact ? 'UAF' : meet.name}</b>
            <span className="uaf-pill">
              {meet.turn === turn
                ? '本回合结算'
                : `剩 ${meet.turn - turn + 1} 回合`}
            </span>
            <span
              className={`uaf-pill ${qualified < 12 ? 'uaf-pill-warn' : 'uaf-pill-ok'}`}
            >
              Lv{meet.rank} <b>{qualified}/15</b>
            </span>
            {!compact && (
              <strong className={qualified < 12 ? 'uaf-warn' : 'uaf-ok'}>
                {qualificationSummary(qualified)}
              </strong>
            )}
          </>
        ) : (
          <b>大会结束 · {wins} 胜</b>
        )}
        <span className="uaf-stock">
          <img src={UAF_ADVICE_ICON_PATH} alt="" />
          相谈 <b>{data.consultations}</b>
        </span>
        {!compact && (
          <span className="uaf-pill">训练 +{data.trainingBonus}%</span>
        )}
        {data.rankGainIncreased && <b className="uaf-pill uaf-pill-ok">竞技 +3</b>}
      </div>
      <div className="uaf-grid">
        {!compact && (
          <div className="uaf-row uaf-head">
            <span>竞技等级</span>
            {attributes.map((label) => (
              <span key={label}>{label}</span>
            ))}
            <span>合计 / 下次爆发</span>
          </div>
        )}
        {disciplines.map(({ name, effect }, index) => {
          const color = index + 1;
          const ids = UAF_COMMAND_IDS.filter((id) => uafColor(id) === color);
          const sum = ids.reduce((n, id) => n + (data.ranks[id] ?? 0), 0);
          const remaining = data.buffs[index];
          const next = Math.min(500, 50 * (Math.floor(sum / 50) + 1));
          const progressPct =
            sum >= 500 ? 100 : Math.round(((sum % 50) / 50) * 100);
          return (
            <div
              key={name}
              className="uaf-row"
              data-color={color}
              style={{ '--heat-pct': `${progressPct}%` } as CSSProperties}
            >
              <div className="uaf-heat" title={effect}>
                <img src={getUafStanceIconPath(color)} alt="" />
                <b>{name}</b>
                {remaining > 0 && <strong>{remaining}次</strong>}
              </div>
              {!compact &&
                ids.map((id) => {
                  const rank = data.ranks[id];
                  const gap = meet && rank != null ? meet.rank - rank : 0;
                  const onBoard = current.some((c) => c.commandId === id);
                  const gain =
                    onBoard && rank != null
                      ? Math.min(
                          gains.find((g) => g.commandId === id)?.gain ?? 0,
                          100 - rank,
                        )
                      : 0;
                  return (
                    <div
                      key={id}
                      className="uaf-sport"
                      data-active={
                        (onBoard && (!selected || gain > 0)) || undefined
                      }
                      title={`${UAF_SPORT_NAMES[id]} · ${attributes[uafTarget(id) - 1]}${gap > 0 ? ` · 差 ${gap}` : ''}`}
                    >
                      <img
                        src={getUafSportIconPath(id)}
                        alt={UAF_SPORT_NAMES[id]}
                      />
                      <b>{rank ?? '–'}</b>
                      {gain > 0 && <small className="uaf-ok">+{gain}</small>}
                      {gap > 0 && <small className="uaf-warn">差{gap}</small>}
                    </div>
                  );
                })}
              <div className="uaf-total">
                <b>{sum}</b>
                {sum < 500 && (
                  <>
                    {!compact && <span className="uaf-next">/ {next}</span>}
                    <span>差{next - sum}</span>
                  </>
                )}
              </div>
              {compact && (
                <span className="uaf-heat-bar" aria-hidden="true">
                  <i style={{ width: `${progressPct}%` }} />
                </span>
              )}
            </div>
          );
        })}
      </div>
      {!compact && data.competitions.length > 0 && (
        <div className="uaf-caption">
          {data.competitions.map((item) => (
            <span key={item.type} className="uaf-pill">
              {UAF_MEETS[item.type - 1]?.name} <b>{item.wins.length}</b> 胜
            </span>
          ))}
        </div>
      )}
      {!compact && showAI && (action || error || busy) && (
        <div className="uaf-recommend" role="status">
          <Bot size={16} />
          {error ||
            (busy && !refining
              ? '计算推荐中…'
              : action && (
                  <>
                    <b>推荐 · {action.label}</b>
                    {result?.options?.uafSearchMode === 'policy' && (
                      <span>模型直推</span>
                    )}
                    <span>{Math.round(action.scoreMean)} 分</span>
                    <UafAdvice action={action} stats={info.stats} />
                    {result?.searchStats?.maxDepth != null && (
                      <span
                        title={`推演 ${result.searchStats.simulations} 次 · 终局 ${result.searchStats.terminal ?? 0} 次`}
                      >
                        最深 {result.searchStats.maxDepth} 回合
                      </span>
                    )}
                  </>
                ))}
        </div>
      )}
    </section>
  );
}
