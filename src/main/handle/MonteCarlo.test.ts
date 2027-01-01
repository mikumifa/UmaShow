import { desktopEngineOptions } from './MonteCarlo';

jest.mock('electron', () => ({}));

test('desktop UAF uses native tuning and its own targets for actions and events', () => {
  const uafTargets = [0, 800, 0, 1300, 0];
  const larc = {
    modelPath: 'arc.onnx',
    threadNum: 2,
    targetPower: 1400,
    targetGuts: 1000,
    eventStrength: 75,
    radicalFactor: 9,
  };
  const settings = { ...larc, uafTargets, uafModelPath: 'uaf.onnx' };
  expect(desktopEngineOptions(7, settings)).toEqual({
    modelPath: 'uaf.onnx',
    uafTargets,
    uafSearchMode: 'auto',
  });
  expect(
    desktopEngineOptions(7, { ...settings, uafSearchMode: 'tree' }),
  ).toEqual({
    modelPath: 'uaf.onnx',
    uafTargets,
    uafSearchMode: 'tree',
  });
  expect(desktopEngineOptions(6, settings)).toEqual(larc);
});

test('older desktop callers can still send shared targets', () => {
  expect(
    desktopEngineOptions(7, { targetGuts: 1200, modelPath: 'arc.onnx' }),
  ).toMatchObject({ modelPath: '', targetGuts: 1200 });
});
