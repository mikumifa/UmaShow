import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MonteCarloProvider } from './MonteCarloProvider';
import UmaAiSettingsDialog from './UmaAiSettingsDialog';

const key = 'recommendation.settings.v2';
const original = window.electron;
const selectModel = jest.fn();

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

beforeEach(() => {
  window.electron = {
    monteCarlo: {
      selectModel,
      status: async () => ({ available: true, engines: { 7: true, 6: false } }),
      stop: async () => undefined,
      loadLatestState: async () => null,
      onStateCaptured: () => () => undefined,
    },
  } as unknown as typeof window.electron;
});
afterEach(() => {
  window.electron = original;
  selectModel.mockReset();
  localStorage.removeItem(key);
});

function Host() {
  const [open, setOpen] = useState(true);
  return (
    <MonteCarloProvider>
      <button type="button" onClick={() => setOpen(true)}>
        打开
      </button>
      <UmaAiSettingsDialog open={open} onClose={() => setOpen(false)} />
    </MonteCarloProvider>
  );
}

const tab = (name: string) => screen.getByRole('tab', { name });
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

test('opens directly on UAF with only the two supported targets and no tuning controls', async () => {
  render(<Host />);
  expect(await screen.findByRole('tabpanel', { name: 'UAF' })).toBeVisible();
  expect(tab('UAF')).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('combobox')).toHaveLength(2);
  expect(screen.getByLabelText('耐力软上限')).toHaveValue('0');
  expect(screen.getByLabelText('毅力软上限')).toHaveValue('1300');
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(
    screen.queryByText(/速度|力量|智力|路线倾向|搜索设置|预算|线程|凯旋门参数/),
  ).toBeNull();
  expect(
    screen.getByText('内置 V3 D256').closest('details'),
  ).not.toHaveAttribute('open');
  fireEvent.keyDown(tab('UAF'), { key: 'ArrowRight' });
  expect(tab('凯旋门')).toHaveFocus();
  expect(screen.getByRole('tabpanel', { name: '凯旋门' })).toBeVisible();
  expect(screen.getByText('凯旋门 推荐引擎不可用')).toBeVisible();
  expect(screen.queryByText('内置 V3 D256')).toBeNull();
  expect(screen.queryByLabelText('毅力软上限')).toBeNull();
  click('取消');
  expect(localStorage.getItem(key)).toBeNull();
  click('打开');
  expect(tab('UAF')).toHaveAttribute('aria-selected', 'true');
});

test('switching and resetting LArc preserves the UAF draft, model and shared switch', async () => {
  selectModel.mockResolvedValueOnce('D:\\models\\custom.onnx');
  render(<Host />);
  fireEvent.click(await screen.findByRole('switch'));
  fireEvent.change(screen.getByLabelText('耐力软上限'), {
    target: { value: '800' },
  });
  fireEvent.change(screen.getByLabelText('毅力软上限'), {
    target: { value: '0' },
  });
  fireEvent.click(screen.getByText('推荐模型'));
  click('选择 ONNX 模型');
  expect(await screen.findByText('custom.onnx')).toBeVisible();
  fireEvent.click(tab('凯旋门'));
  expect(screen.queryByText('custom.onnx')).toBeNull();
  click('恢复本页默认');
  fireEvent.click(tab('UAF'));
  expect(screen.getByLabelText('耐力软上限')).toHaveValue('800');
  expect(screen.getByLabelText('毅力软上限')).toHaveValue('0');
  expect(screen.getByRole('switch')).toBeChecked();
  click('保存设置');
  expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({
    enabled: true,
    options: {
      modelPath: '',
      uafModelPath: 'D:\\models\\custom.onnx',
      uafTargets: [0, 800, 0, 0, 0],
    },
  });
});

test('UAF reset returns to the bundled model without changing LArc or enabling recommendations', async () => {
  localStorage.setItem(
    key,
    JSON.stringify({
      enabled: false,
      options: {
        modelPath: 'arc.onnx',
        targetPower: 1250,
        threadNum: 2,
        uafModelPath: 'uaf.onnx',
        uafTargets: [0, 600, 0, 1000, 0],
      },
    }),
  );
  render(<Host />);
  expect(await screen.findByText('uaf.onnx')).toBeVisible();
  click('恢复本页默认');
  expect(screen.getByText('内置 V3 D256')).toBeVisible();
  fireEvent.click(tab('凯旋门'));
  expect(screen.getByText('arc.onnx')).toBeVisible();
  click('保存设置');
  expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({
    enabled: false,
    options: {
      modelPath: 'arc.onnx',
      targetPower: 1250,
      threadNum: 2,
      uafModelPath: '',
      uafTargets: [0, 0, 0, 1300, 0],
    },
  });
  click('打开');
  expect(tab('UAF')).toHaveAttribute('aria-selected', 'true');
});
