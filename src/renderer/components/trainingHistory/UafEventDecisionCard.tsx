import {
  bindUafEventChoices,
  uafSkillName,
  uafStoryChoices,
} from 'constant/uafEventData';
import type { UafEventBranch } from 'constant/uafEventData';
import type {
  TrainingHistoryTurnEntry,
  UafEventDecision,
  UafEventEstimate,
} from 'types/gameTypes';

type EventEntry = Extract<TrainingHistoryTurnEntry, { type: 'event' }>;

const reasons: Record<string, string> = {
  event_fixed: '固定预设',
  event_mcts: '蒙特卡洛',
  event_terminal: '终局估值',
  event_guard: '保护目标技能',
  event_unavailable: '保守选择',
  event_incomplete: '资料不全 · 保守',
  event_recorded: '未记录依据',
  event_single: '唯一选项',
  succession: '继承事件',
  event: '无选项事件',
};

const sources: Record<string, string> = {
  server: '游戏收益',
  cache: '共享缓存',
  catalog: '事件库',
};

function menuNumbers(entry: EventEntry) {
  const event = entry.event as {
    event_contents_info?: {
      choice_array?: { gain_select_id_index?: number }[];
    };
  };
  const choices = event?.event_contents_info?.choice_array;
  if (!Array.isArray(choices)) return [];
  return choices.map((choice, index) => {
    const id = Number(choice?.gain_select_id_index);
    return Number.isInteger(id) && id > 0 ? id : index + 1;
  });
}

function choiceLabel(number: number, menu: number[]) {
  const position = menu.indexOf(number) + 1;
  return position && position !== number
    ? `选项 ${position}（#${number}）`
    : `选项 ${number}`;
}

export function decisionSummary(entry: EventEntry) {
  const choice = entry.uafEvent;
  if (!choice) return '';
  const reason = reasons[choice.reason] || '历史选择';
  return choice.number > 0
    ? `${choiceLabel(choice.number, menuNumbers(entry))} · ${reason}`
    : reason;
}

function blockedReason(
  choice: number,
  decision: UafEventDecision,
  branches: UafEventBranch[],
) {
  const ids = decision.blocked_skills?.[choice] ?? [];
  const names = ids.map(uafSkillName).join('、');
  const early = branches.flatMap((b) => b.early_gold ?? []);
  const gold = early.find(([skill]) => ids.includes(skill));
  if (gold) {
    const [skill, level, later] = gold;
    return `提前获得${uafSkillName(skill)} Lv${level}（后续 Lv${later}）`;
  }
  if (branches.some((b) => b.breaks_chain)) {
    return `断链可能失去${names || '后续技能'}`;
  }
  return `保护${names || '目标技能'}`;
}

function BranchEstimates({ estimate }: { estimate: UafEventEstimate }) {
  const { branches, probabilities, samples } = estimate;
  if (!Array.isArray(branches) || branches.length <= 1) return null;
  let basis = '概率加权';
  if (probabilities == null) basis = '取最低分支';
  else if (samples > 0) basis = `${samples} 次样本`;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-slate-600">
      {branches.map((value, index) => (
        <span
          key={index}
          className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-700"
        >
          分支 {index + 1} · {value.toFixed(3)}
          {probabilities?.[index] != null &&
            ` (${(probabilities[index] * 100).toFixed(1)}%)`}
        </span>
      ))}
      <span className="text-[11px] text-slate-500">{basis}</span>
    </div>
  );
}

export default function UafEventDecisionCard({
  entry,
  storyName,
}: {
  entry: EventEntry;
  storyName: (id: number) => string;
}) {
  const decision = entry.uafEvent;
  if (!decision || decision.number <= 0) return null;
  const {
    estimates = [],
    blocked = [],
    future = [],
    simulations = 0,
  } = decision;
  const menu = menuNumbers(entry);
  const choices = new Set([
    ...menu,
    ...estimates.map((item) => item.choice),
    ...blocked,
    decision.number,
  ]);
  const reference = bindUafEventChoices(
    { options: menu.map((choiceNumber) => ({ choiceNumber })) },
    uafStoryChoices(entry.storyId ?? 0),
  );
  const source = sources[decision.source ?? ''];
  return (
    <section
      aria-label="UAF 事件选择"
      className="rounded-lg border border-amber-200/90 bg-white/90 px-3 py-2.5 text-slate-800 tabular-nums"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <strong className="text-amber-900">{decisionSummary(entry)}</strong>
        {decision.stops && (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800">
            中断连携
          </span>
        )}
        {source && (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
            {source}
          </span>
        )}
        {simulations > 0 && (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
            {simulations} 次 · 深度 {decision.depth}
          </span>
        )}
      </div>
      {future.length > 0 && (
        <p className="mt-1.5 text-[11px] text-slate-600">
          {decision.stops ? '中断后续' : '后续'} ·{' '}
          {future.map((id) => storyName(id)).join(' → ')}
        </p>
      )}
      {Array.from(choices).map((number) => {
        const selected = number === decision.number;
        const estimate = estimates.find((item) => item.choice === number);
        const excluded = blocked.includes(number);
        const branches = reference[menu.indexOf(number) + 1] ?? [];
        const mayStop =
          !(selected && decision.stops) && branches.some((b) => b.breaks_chain);
        if (!estimate && !excluded && !mayStop) return null;
        return (
          <div key={number} className="mt-2 border-t border-amber-100 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={selected ? 'font-semibold text-emerald-800' : ''}
              >
                {choiceLabel(number, menu)}
              </span>
              {selected && (
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  已选
                </span>
              )}
              {estimate && (
                <strong className="text-slate-900">
                  {estimate.score.toFixed(3)}
                </strong>
              )}
              {excluded && (
                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-800">
                  已排除 · {blockedReason(number, decision, branches)}
                </span>
              )}
              {!excluded && mayStop && (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                  可能断链
                </span>
              )}
            </div>
            {estimate && <BranchEstimates estimate={estimate} />}
          </div>
        );
      })}
    </section>
  );
}
