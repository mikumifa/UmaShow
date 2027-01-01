import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type {
  TrainingHistoryTurnEntry,
  UafEventDecision,
} from 'types/gameTypes';
import UafEventDecisionCard, { decisionSummary } from './UafEventDecisionCard';

function entry(
  decision: UafEventDecision,
  story = 830154002,
): Extract<TrainingHistoryTurnEntry, { type: 'event' }> {
  return {
    type: 'event',
    packetIndex: 1,
    receivedAt: 1,
    storyId: story,
    event: {
      event_contents_info: {
        choice_array: [
          { gain_select_id_index: 7 },
          { gain_select_id_index: 11 },
        ],
      },
    },
    uafEvent: decision,
  };
}

test('shows search values, empirical counts and unknown rates from the recording', () => {
  const event = entry({
    number: 7,
    reason: 'event_mcts',
    source: 'cache',
    simulations: 256,
    depth: 5,
    estimates: [
      {
        choice: 7,
        score: 13,
        branches: [10, 14],
        probabilities: [0.25, 0.75],
        samples: 8,
      },
      {
        choice: 11,
        score: 8,
        branches: [8, 14],
        probabilities: null,
        samples: 0,
      },
    ],
  });
  render(<UafEventDecisionCard entry={event} storyName={String} />);
  const detail = screen.getByRole('region', { name: 'UAF 事件选择' });
  expect(detail).toHaveTextContent('选项 1（编号 7） · 蒙特卡洛推演');
  expect(detail).toHaveTextContent('收益来自本机共享缓存');
  expect(detail).toHaveTextContent('模拟 256 次 · 最大深度 5');
  expect(detail).toHaveTextContent('估值 13.000');
  expect(detail).toHaveTextContent('分支 2 · 14.000（75.0%）');
  expect(detail).toHaveTextContent('实战样本 8 次');
  expect(detail).toHaveTextContent('概率未知，取最低分支估值');
  expect(detail).not.toHaveTextContent('50.0%');
});

test('separates an early lower-level gold hint from a broken invitation', () => {
  const event: UafEventDecision = {
    number: 7,
    reason: 'event_guard',
    source: 'catalog',
    blocked: [11],
    blocked_skills: { 11: [202681] },
    future: [830154003],
  };
  const { rerender } = render(
    <UafEventDecisionCard
      entry={entry(event)}
      storyName={(id) => `故事${id}`}
    />,
  );
  expect(
    screen.getByText(/提前获得情绪☆嗨爆↑ Lv1，后续最高 Lv3/),
  ).toBeVisible();
  expect(screen.getByText(/后续事件 · 故事830154003/)).toBeVisible();
  expect(screen.queryByText(/断链/)).not.toBeInTheDocument();
  const invitation = entry(
    { ...event, blocked_skills: { 11: [202801] }, future: [] },
    809044004,
  );
  rerender(<UafEventDecisionCard entry={invitation} storyName={String} />);
  expect(screen.getByText(/断链可能失去抢占先机/)).toBeVisible();
});

test('fixed choices and legacy records never claim to have been simulated', () => {
  const fixed = entry({ number: 11, reason: 'event_fixed' });
  expect(decisionSummary(fixed)).toBe('选项 2（编号 11） · 按固定预设选择');
  render(<UafEventDecisionCard entry={fixed} storyName={String} />);
  expect(screen.queryByText(/估值|模拟|排除/)).not.toBeInTheDocument();
  expect(
    decisionSummary(entry({ number: 11, reason: 'event_recorded' })),
  ).toContain('历史未记录决策依据');
  expect(decisionSummary({ ...fixed, uafEvent: undefined })).toBe('');
});

test('shows a recorded stop even without a matching local story', () => {
  const event = entry(
    { number: 11, reason: 'event_mcts', stops: true, future: [121] },
    120,
  );
  render(<UafEventDecisionCard entry={event} storyName={String} />);
  expect(screen.getByText('中断连续事件')).toBeVisible();
  expect(screen.getByText('中断后不再触发 · 121')).toBeVisible();
});
