import { act, render } from '@testing-library/react';
import {
  MonteCarloProvider,
  useMonteCarloRecommendation,
} from 'renderer/components/MonteCarloProvider';

function Counter() {
  const { result, autoRefine } = useMonteCarloRecommendation();
  return <output>{autoRefine ? result?.actions?.[0]?.searches : 'off'}</output>;
}

test('mobile accumulates independent samples only while monitoring and resets on turn change', async () => {
  const previous = window.electron;
  jest.useFakeTimers();
  const state = {
    sequence: 1,
    scenarioId: 6,
    gameStage: 1,
    turn: 8,
    state: { turn: 8 },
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
  try {
    await tick(0);
    expect(container.textContent).toBe('256');
    await tick(500);
    expect(container.textContent).toBe('512');
    rerender(view(false));
    await tick(2000);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalled();
    rerender(view(true));
    await tick(500);
    expect(container.textContent).toBe('768');
    await act(async () =>
      capture({ ...state, turn: 9, sequence: 2, state: { turn: 9 } }),
    );
    await tick(500);
    expect(container.textContent).toBe('256');
  } finally {
    unmount();
    localStorage.removeItem('recommendation.settings.v2');
    window.electron = previous;
    jest.useRealTimers();
  }
});
