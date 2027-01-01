import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import EventChoiceSelector from './EventChoiceSelector';

test('UAF searches only local multi-option stories without changing unrecorded saved choices', async () => {
  const previous = window.electron;
  const getStoryDetail = jest.fn();
  Object.defineProperty(window, 'electron', {
    value: { utils: { getStoryDetail } },
    configurable: true,
  });
  const update = jest.fn();
  try {
    render(
      <EventChoiceSelector
        isUaf
        stories={[
          { id: 830154002, name: '测试事件 A' },
          { id: 830154003, name: '测试事件 B' },
          { id: 999154002, name: '未收录事件' },
        ]}
        fixedEventChoices={{ '999154002': 4 }}
        setFixedEventChoices={update}
      />,
    );
    expect(screen.getByText('第 4 项（本地未收录）')).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText('搜索事件名称'), {
      target: { value: '测试事件' },
    });
    expect(await screen.findByText('测试事件 A')).toBeTruthy();
    expect(screen.queryByText('测试事件 B')).toBeNull();
    fireEvent.click(screen.getByText('添加'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]({ '999154002': 4 })).toEqual({
      '999154002': 4,
      '830154002': 1,
    });
    expect(getStoryDetail).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(window, 'electron', {
      value: previous,
      configurable: true,
    });
  }
});
