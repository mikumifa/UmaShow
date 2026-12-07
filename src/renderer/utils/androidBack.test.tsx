import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import ToolsHub from 'renderer/components/autoResearch/ToolsHub';
import { SuccessionPickerDialog } from 'renderer/components/succession/SuccessionPicker';
import {
  ANDROID_BACK_PRIORITY,
  dispatchAndroidBack,
  installWebBackBridge,
  registerAndroidBackHandler,
  resetAndroidBackHandlersForTests,
  useAndroidBack,
} from './androidBack';

function dispatchBack() {
  return { prevented: dispatchAndroidBack() };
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

  test('non-career tab -> ToolsHub -> calculation settings -> nested modal unwinds without jumping to career', () => {
    function AppHarness() {
      const [activeTab, setActiveTab] = useState<'career' | 'daily'>('daily');
      const [activeApp, setActiveApp] = useState<'succession' | null>(
        'succession',
      );
      const [settingsOpen, setSettingsOpen] = useState(false);
      const [nestedOpen, setNestedOpen] = useState(false);

      useAndroidBack(
        activeTab !== 'career',
        () => setActiveTab('career'),
        ANDROID_BACK_PRIORITY.TAB,
      );
      useAndroidBack(
        settingsOpen,
        () => setSettingsOpen(false),
        ANDROID_BACK_PRIORITY.MODAL,
      );
      useAndroidBack(
        nestedOpen,
        () => setNestedOpen(false),
        ANDROID_BACK_PRIORITY.MODAL,
      );

      return (
        <div>
          <div data-testid="tab">{activeTab}</div>
          {activeTab === 'daily' ? (
            <ToolsHub
              activeApp={activeApp}
              onSelectApp={(next) => setActiveApp(next as 'succession' | null)}
              successionContent={
                <div>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                  >
                    打开最优种马路线设置
                  </button>
                  {settingsOpen ? (
                    <div className="successionCalculationSettingsBackdrop">
                      <section
                        role="dialog"
                        aria-modal="true"
                        aria-label="最优种马路线计算设置"
                      >
                        <header>
                          <h2>最优种马路线设置</h2>
                          <button
                            type="button"
                            aria-label="关闭设置"
                            onClick={() => setSettingsOpen(false)}
                          >
                            ×
                          </button>
                        </header>
                        <button
                          type="button"
                          onClick={() => setNestedOpen(true)}
                        >
                          打开黑名单
                        </button>
                        {nestedOpen ? (
                          <div className="successionPickerOverlay">
                            <section
                              role="dialog"
                              aria-modal="true"
                              aria-label="黑名单马娘"
                            >
                              <header>
                                <h3>黑名单马娘</h3>
                                <button
                                  type="button"
                                  className="successionPickerClose"
                                  aria-label="关闭黑名单马娘"
                                  onClick={() => setNestedOpen(false)}
                                >
                                  ×
                                </button>
                              </header>
                            </section>
                          </div>
                        ) : null}
                      </section>
                    </div>
                  ) : null}
                </div>
              }
            />
          ) : null}
        </div>
      );
    }

    render(<AppHarness />);

    act(() => {
      screen.getByRole('button', { name: '打开最优种马路线设置' }).click();
    });
    expect(
      screen.getByRole('dialog', { name: '最优种马路线计算设置' }),
    ).toBeTruthy();

    act(() => {
      screen.getByRole('button', { name: '打开黑名单' }).click();
    });
    expect(screen.getByRole('dialog', { name: '黑名单马娘' })).toBeTruthy();

    // 1st back closes ONLY the nested modal.
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(screen.queryByRole('dialog', { name: '黑名单马娘' })).toBeNull();
    expect(
      screen.getByRole('dialog', { name: '最优种马路线计算设置' }),
    ).toBeTruthy();
    expect(screen.getByTestId('tab').textContent).toBe('daily');

    // 2nd back closes ONLY 最优种马路线设置; stays on 种马设计, NOT career!
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(
      screen.queryByRole('dialog', { name: '最优种马路线计算设置' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: '打开最优种马路线设置' }),
    ).toBeTruthy();
    expect(screen.getByTestId('tab').textContent).toBe('daily');

    // 3rd back returns from 种马设计 to 工具 hub.
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(screen.getByTestId('tab').textContent).toBe('daily');
    expect(
      screen.queryByRole('button', { name: '打开最优种马路线设置' }),
    ).toBeNull();

    // 4th back switches from 工具 tab back to 育成 (career).
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(screen.getByTestId('tab').textContent).toBe('career');

    // 5th back is unhandled (allows app exit).
    act(() => {
      expect(dispatchBack().prevented).toBe(false);
    });
  });

  test('automatically closes any unregistered floating dialog with an × close button before subpage/tab', () => {
    const onItemRemove = jest.fn();

    function UnregisteredDialogHarness() {
      const [activeTab, setActiveTab] = useState<'career' | 'daily'>('daily');
      const [activeApp, setActiveApp] = useState<'succession' | null>(
        'succession',
      );
      const [popupOpen, setPopupOpen] = useState(true);

      useAndroidBack(
        activeTab !== 'career',
        () => setActiveTab('career'),
        ANDROID_BACK_PRIORITY.TAB,
      );

      return (
        <div>
          <div data-testid="tab">{activeTab}</div>
          <ToolsHub
            activeApp={activeApp}
            onSelectApp={(next) => setActiveApp(next as 'succession' | null)}
            successionContent={
              <div>
                <span>主页面</span>
                {popupOpen ? (
                  <div className="fixed inset-0 z-50">
                    <div role="dialog" aria-modal="true" aria-label="临时浮框">
                      <header>
                        <h3>临时浮框</h3>
                        <button
                          type="button"
                          onClick={() => setPopupOpen(false)}
                        >
                          ×
                        </button>
                      </header>
                      <div>
                        <button
                          type="button"
                          aria-label="移除条目"
                          onClick={onItemRemove}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            }
          />
        </div>
      );
    }

    render(<UnregisteredDialogHarness />);
    expect(screen.getByRole('dialog', { name: '临时浮框' })).toBeTruthy();

    // Back clicks the header × close button (NOT the body 移除条目 × button) and keeps ToolsHub + tab intact.
    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(screen.queryByRole('dialog', { name: '临时浮框' })).toBeNull();
    expect(onItemRemove).not.toHaveBeenCalled();
    expect(screen.getByText('主页面')).toBeTruthy();
    expect(screen.getByTestId('tab').textContent).toBe('daily');
  });

  test('closes unregistered Lucide-X floating modal even when zero back handlers are registered', () => {
    function StandaloneModal() {
      const [open, setOpen] = useState(true);
      if (!open) return <div data-testid="closed">closed</div>;
      return (
        <div className="fixed inset-0 z-50">
          <div>
            <div className="flex items-start justify-between">
              <div>马娘详情</div>
              <button type="button" onClick={() => setOpen(false)}>
                <svg className="lucide lucide-x" aria-hidden="true" />
              </button>
            </div>
            <div>内容区</div>
          </div>
        </div>
      );
    }

    render(<StandaloneModal />);
    expect(screen.queryByTestId('closed')).toBeNull();

    act(() => {
      expect(dispatchBack().prevented).toBe(true);
    });
    expect(screen.getByTestId('closed')).toBeTruthy();

    act(() => {
      expect(dispatchBack().prevented).toBe(false);
    });
  });
});
