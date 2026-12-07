import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import ToolsHub from 'renderer/components/autoResearch/ToolsHub';
import { SuccessionPickerDialog } from 'renderer/components/succession/SuccessionPicker';
import {
  ANDROID_BACK_PRIORITY,
  installWebBackBridge,
  registerAndroidBackHandler,
  resetAndroidBackHandlersForTests,
  useAndroidBack,
} from './androidBack';

function dispatchBack() {
  const event = new Event('autouma:back', { cancelable: true });
  const notPrevented = window.dispatchEvent(event);
  return { prevented: !notPrevented };
}

describe('androidBack LIFO back stack', () => {
  afterEach(() => {
    resetAndroidBackHandlersForTests();
  });

  test('closes modals before subpages even when subpage registered earlier', () => {
    const calls: string[] = [];
    const unregisterToolsHub = registerAndroidBackHandler(
      () => {
        calls.push('toolsHub');
      },
      ANDROID_BACK_PRIORITY.SUBPAGE,
    );
    const unregisterMatchingModal = registerAndroidBackHandler(
      () => {
        calls.push('matchingModal');
        unregisterMatchingModal();
      },
      ANDROID_BACK_PRIORITY.MODAL,
    );

    expect(dispatchBack().prevented).toBe(true);
    expect(calls).toEqual(['matchingModal']);

    expect(dispatchBack().prevented).toBe(true);
    expect(calls).toEqual(['matchingModal', 'toolsHub']);

    unregisterToolsHub();
    expect(dispatchBack().prevented).toBe(false);
  });

  test('runs same-priority handlers in strict LIFO order and ignores re-renders', () => {
    const calls: string[] = [];

    function LayeredDialogs({
      outerTick,
      showInner,
    }: {
      outerTick: number;
      showInner: boolean;
    }) {
      useAndroidBack(
        true,
        () => {
          calls.push(`outer:${outerTick}`);
        },
        ANDROID_BACK_PRIORITY.MODAL,
      );
      useAndroidBack(
        showInner,
        () => {
          calls.push('inner');
        },
        ANDROID_BACK_PRIORITY.MODAL,
      );
      return null;
    }

    const { rerender, unmount } = render(
      <LayeredDialogs outerTick={1} showInner />,
    );
    // Re-rendering outer while inner stays open must NOT move outer above inner.
    rerender(<LayeredDialogs outerTick={2} showInner />);

    expect(dispatchBack().prevented).toBe(true);
    expect(calls).toEqual(['inner']);

    rerender(<LayeredDialogs outerTick={3} showInner={false} />);
    expect(dispatchBack().prevented).toBe(true);
    expect(calls).toEqual(['inner', 'outer:3']);

    unmount();
    expect(dispatchBack().prevented).toBe(false);
  });

  test('falls through when top handler returns false', () => {
    const calls: string[] = [];
    const unregSub = registerAndroidBackHandler(
      () => {
        calls.push('subpage');
      },
      ANDROID_BACK_PRIORITY.SUBPAGE,
    );
    const unregModal = registerAndroidBackHandler(
      () => {
        calls.push('modal-skip');
        return false;
      },
      ANDROID_BACK_PRIORITY.MODAL,
    );

    expect(dispatchBack().prevented).toBe(true);
    expect(calls).toEqual(['modal-skip', 'subpage']);

    unregModal();
    unregSub();
  });

  test('prioritizes filter sheets above modals', () => {
    const calls: string[] = [];
    const unregModal = registerAndroidBackHandler(
      () => {
        calls.push('modal');
      },
      ANDROID_BACK_PRIORITY.MODAL,
    );
    const unregSheet = registerAndroidBackHandler(
      () => {
        calls.push('sheet');
      },
      ANDROID_BACK_PRIORITY.SHEET,
    );

    expect(dispatchBack().prevented).toBe(true);
    expect(calls).toEqual(['sheet']);

    unregSheet();
    unregModal();
  });

  test('ToolsHub -> Matching dialog -> nested Detail dialog unwinds one layer per back press', () => {
    const onSelectApp = jest.fn();

    function Harness() {
      const [activeApp, setActiveApp] = useState<'succession' | null>(
        'succession',
      );
      const [matchingOpen, setMatchingOpen] = useState(false);
      const [detailOpen, setDetailOpen] = useState(false);

      return (
        <ToolsHub
          activeApp={activeApp}
          onSelectApp={(next) => {
            onSelectApp(next);
            setActiveApp(next as 'succession' | null);
          }}
          successionContent={
            <div>
              <span>种马设计页</span>
              <button type="button" onClick={() => setMatchingOpen(true)}>
                查看已有
              </button>
              {matchingOpen ? (
                <>
                  <SuccessionPickerDialog
                    ariaLabel="满足条件的已育成马娘"
                    title="满足条件的已育成马娘"
                    onClose={() => setMatchingOpen(false)}
                  >
                    <button type="button" onClick={() => setDetailOpen(true)}>
                      查看详细
                    </button>
                  </SuccessionPickerDialog>
                  {detailOpen ? (
                    <SuccessionPickerDialog
                      ariaLabel="因子详情"
                      title="因子详情"
                      onClose={() => setDetailOpen(false)}
                    >
                      <div>详情内容</div>
                    </SuccessionPickerDialog>
                  ) : null}
                </>
              ) : null}
            </div>
          }
        />
      );
    }

    render(<Harness />);
    // Open matching modal, then open nested detail modal (matching real user flow).
    act(() => {
      screen.getByRole('button', { name: '查看已有' }).click();
    });
    expect(
      screen.getByRole('dialog', { name: '满足条件的已育成马娘' }),
    ).toBeTruthy();

    act(() => {
      screen.getByRole('button', { name: '查看详细' }).click();
    });
    expect(screen.getByRole('dialog', { name: '因子详情' })).toBeTruthy();

    // 1st back closes ONLY the nested detail dialog.
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(screen.queryByRole('dialog', { name: '因子详情' })).toBeNull();
    expect(
      screen.getByRole('dialog', { name: '满足条件的已育成马娘' }),
    ).toBeTruthy();
    expect(onSelectApp).not.toHaveBeenCalled();

    // 2nd back closes ONLY the matching modal; succession planner stays open.
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(
      screen.queryByRole('dialog', { name: '满足条件的已育成马娘' }),
    ).toBeNull();
    expect(screen.getByText('种马设计页')).toBeTruthy();
    expect(onSelectApp).not.toHaveBeenCalled();

    // 3rd back exits ToolsHub mini-app back to Tools home.
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(onSelectApp).toHaveBeenCalledWith(null);
  });

  test('installWebBackBridge routes browser popstate into LIFO back stack', () => {
    const uninstall = installWebBackBridge();
    const calls: string[] = [];
    const unregSub = registerAndroidBackHandler(
      () => {
        calls.push('subpage');
        unregSub();
      },
      ANDROID_BACK_PRIORITY.SUBPAGE,
    );
    const unregModal = registerAndroidBackHandler(
      () => {
        calls.push('modal');
        unregModal();
      },
      ANDROID_BACK_PRIORITY.MODAL,
    );

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(calls).toEqual(['modal']);

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(calls).toEqual(['modal', 'subpage']);

    uninstall();
  });
});
