import { act, render } from '@testing-library/react';
import {
  MonteCarloProvider,
  useMonteCarloRecommendation,
} from 'renderer/components/MonteCarloProvider';
import type { MonteCarloCapturedState } from 'types/monteCarlo';

function Counter() {
  const { result, autoRefine } = useMonteCarloRecommendation();
  return <output>{autoRefine ? result?.actions?.[0]?.searches : 'off'}</output>;
}

function mountMonitor(scenarioId: number, extra: Record<string, unknown> = {}) {
  const previous = window.electron;
  jest.useFakeTimers();
  const state: MonteCarloCapturedState = {
    sequence: 1,
    capturedAt: Date.now(),
    scenarioId,
    gameStage: 1,
    turn: 8,
    state: { turn: 8, ...extra },
  };
  let capture!: (value: typeof state) => void;
  const analyze = jest.fn(async () => ({
    ok: true,
    bestActionId: 1,
    actions: [
      {
        id: 1,
        searches: 256,
        train: 0,
        scoreMean: 20000,
        scoreStdev: 5,
        value: 20000,
      },
    ],
  }));
  const stop = jest.fn(async () => undefined);
  window.electron = {
    monteCarlo: {
      analyze,
      stop,
      onStateCaptured: (cb: typeof capture) => {
        capture = cb;
        return () => {};
      },
      loadLatestState: async () => state,
      status: async () => ({ available: true }),
    },
  } as unknown as typeof window.electron;
  localStorage.setItem(
    'recommendation.settings.v2',
    JSON.stringify({ enabled: true }),
  );
  const view = (active: boolean) => (
    <MonteCarloProvider defaultAutoRefine refinementActive={active}>
      <Counter />
    </MonteCarloProvider>
  );
  const tick = async (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  const { container, rerender, unmount } = render(view(true));
  const setActive = (active: boolean) => rerender(view(active));
  const update = (next: { turn: number } & Record<string, unknown>) =>
    act(async () =>
      capture({ ...state, turn: next.turn, sequence: 2, state: next }),
    );
  const cleanup = () => {
    unmount();
    localStorage.removeItem('recommendation.settings.v2');
    window.electron = previous;
    jest.useRealTimers();
  };
  return { container, setActive, update, analyze, stop, tick, cleanup };
}

test('mobile accumulates independent samples only while monitoring and resets on turn change', async () => {
  const { container, setActive, update, analyze, stop, tick, cleanup } =
    mountMonitor(6);
  try {
    await tick(0);
    expect(container.textContent).toBe('256');
    await tick(500);
    expect(container.textContent).toBe('512');
    setActive(false);
    await tick(2000);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalled();
    setActive(true);
    await tick(500);
    expect(container.textContent).toBe('768');
    await update({ turn: 9 });
    await tick(500);
    expect(container.textContent).toBe('256');
  } finally {
    cleanup();
  }
});

test('UAF consultations discard old samples and restart refinement on the same turn', async () => {
  const { container, update, analyze, stop, tick, cleanup } = mountMonitor(7, {
    uaf_trainingColor: [1, 2, 1, 3, 2],
    uaf_xiangtanRemain: 3,
  });
  try {
    await tick(0);
    expect(container.textContent).toBe('256');
    await tick(500);
    expect(container.textContent).toBe('512');
    const changed = {
      turn: 8,
      uaf_trainingColor: [2, 2, 2, 3, 2],
      uaf_xiangtanRemain: 2,
    };
    await update(changed);
    expect(container.textContent).toBe('');
    expect(stop).toHaveBeenCalled();
    await tick(500);
    expect(analyze).toHaveBeenLastCalledWith(changed, expect.any(Object));
    expect(container.textContent).toBe('256');
    await tick(500);
    expect(container.textContent).toBe('512');
    expect(analyze).toHaveBeenCalledTimes(4);
  } finally {
    cleanup();
  }
});
