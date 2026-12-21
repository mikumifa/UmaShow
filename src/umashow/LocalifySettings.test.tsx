import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { monitor } from './bridge';
import LocalifySettings from './LocalifySettings';
import { defaults, readProfile, exportProfile } from './localify';

jest.mock('./bridge', () => ({
  monitor: { localify: jest.fn(), pickResource: jest.fn() },
}));
test('Localify JSON keeps only supported settings and does not opt into network forwarding', () => {
  const p = readProfile({
    replaceFont: true,
    replaceToCustomFont: true,
    staticEntriesUseHash: true,
    staticEntriesUseTextIdName: true,
    cySpringUpdateMode: null,
    dicts: ['a.json', 'b.json', 'a.json'],
    packetNotifier: 'ignored',
    dumpMsgPackRequest: true,
    forceLandscape: true,
    maxFps: 240,
    resolution3dScale: 99,
    uiAnimationScale: 0,
  });
  expect(p).toMatchObject({
    maxFps: 144,
    autoFitWindow: true,
    replaceToBuiltinFont: false,
    staticEntriesUseHash: false,
    forceLandscape: true,
    resolution3dScale: 3,
    uiAnimationScale: 0.1,
    dicts: ['a.json', 'b.json'],
  });
  expect(exportProfile(p)).not.toMatch(
    /packetNotifier|dumpMsgPackRequest|cySpringUpdateMode/,
  );
  expect(readProfile(JSON.parse(exportProfile(p)))).toEqual(p);
  expect(readProfile({ replaceFont: true, maxFps: 0 })).toMatchObject({
    replaceToBuiltinFont: true,
    maxFps: 0,
  });
});
test('rejects incompatible files and invalid paths instead of overwriting configuration', () => {
  for (const bad of [
    [],
    { unrelated: 40 },
    { maxFps: 'speed' },
    { blockGacha: 'false' },
    { dicts: ['../../x'] },
    { textIdDict: 'x\0y' },
  ])
    expect(() => readProfile(bad)).toThrow();
});
test('settings persist graphics and layout changes, and importing needs confirmation', async () => {
  let profile = defaults;
  (monitor.localify as jest.Mock).mockImplementation(async (params) => {
    profile = params.profile ?? profile;
    return { profile, history: [], loaded: false, report: '' };
  });
  (monitor.pickResource as jest.Mock).mockResolvedValue({
    json: '{"maxFps":120,"blockGacha":true}',
  });
  const { unmount } = render(<LocalifySettings game={false} />);
  fireEvent.click(
    await screen.findByRole('switch', { name: /分屏自动适配宽度/ }),
  );
  fireEvent.click(screen.getByText('画质与帧率'));
  fireEvent.click(screen.getByText('90'));
  await waitFor(() =>
    expect(profile).toMatchObject({ autoFitWindow: false, maxFps: 90 }),
  );
  unmount();
  render(<LocalifySettings game={false} />);
  const fit = await screen.findByRole('switch', { name: /分屏自动适配宽度/ });
  expect((fit as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByText('导入配置'));
  const apply = await screen.findByText('确认覆盖');
  expect(profile.maxFps).toBe(90);
  fireEvent.click(apply);
  await waitFor(() =>
    expect(profile).toMatchObject({ maxFps: 120, blockGacha: true }),
  );
  fireEvent.click(screen.getByText('恢复默认'));
  fireEvent.click(screen.getByText('取消'));
  expect(profile.maxFps).toBe(120);
});
