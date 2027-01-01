import fs from 'fs';
import os from 'os';
import path from 'path';

describe('resolveAssetPath', () => {
  const originalResourcesPath = process.resourcesPath;
  let tmpRoot: string;

  beforeEach(() => {
    jest.resetModules();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'umashow-asset-protocol-'));
  });

  afterEach(() => {
    Object.defineProperty(process, 'resourcesPath', {
      value: originalResourcesPath,
      configurable: true,
    });
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    jest.dontMock('main/paths');
    jest.dontMock('electron');
  });

  function loadResolver(
    assetsPath: string,
    appPath: string,
    resourcesPath?: string,
  ) {
    Object.defineProperty(process, 'resourcesPath', {
      value: resourcesPath,
      configurable: true,
    });
    jest.doMock('electron', () => ({
      net: { fetch: jest.fn() },
      protocol: { handle: jest.fn() },
    }));
    jest.doMock('main/paths', () => ({
      ASSETS_PATH: assetsPath,
      APP_PATH: appPath,
    }));
    // eslint-disable-next-line global-require
    return require('./AssetProtocol') as typeof import('./AssetProtocol');
  }

  test('resolves packaged web-assets from resources/web-assets regardless of cwd', () => {
    const resourcesDir = path.join(tmpRoot, 'resources');
    const assetsDir = path.join(resourcesDir, 'assets');
    const appDir = path.join(resourcesDir, 'app.asar');
    const storyIcon = path.join(
      resourcesDir,
      'web-assets',
      'icons',
      'story',
      'utx_ico_storyprogress_01.png',
    );
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(path.dirname(storyIcon), { recursive: true });
    fs.writeFileSync(storyIcon, 'png');

    const { resolveAssetPath } = loadResolver(assetsDir, appDir, resourcesDir);

    expect(resolveAssetPath('icons/story/utx_ico_storyprogress_01.png')).toBe(
      storyIcon,
    );
    expect(resolveAssetPath('./icons/story/utx_ico_storyprogress_01.png')).toBe(
      storyIcon,
    );
  });

  test('falls back to APP_PATH/dist/renderer when resources/web-assets is absent', () => {
    const resourcesDir = path.join(tmpRoot, 'resources');
    const assetsDir = path.join(resourcesDir, 'assets');
    const appDir = path.join(resourcesDir, 'app');
    const rendererIcon = path.join(
      appDir,
      'dist',
      'renderer',
      'icons',
      'story',
      'utx_ico_storyprogress_00.png',
    );
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(path.dirname(rendererIcon), { recursive: true });
    fs.writeFileSync(rendererIcon, 'png');

    const { resolveAssetPath } = loadResolver(assetsDir, appDir, resourcesDir);

    expect(resolveAssetPath('icons/story/utx_ico_storyprogress_00.png')).toBe(
      rendererIcon,
    );
  });

  test('rejects path traversal and invalid inputs', () => {
    const resourcesDir = path.join(tmpRoot, 'resources');
    const assetsDir = path.join(resourcesDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'secret.txt'), 'secret');

    const { resolveAssetPath } = loadResolver(
      assetsDir,
      path.join(resourcesDir, 'app'),
      resourcesDir,
    );

    expect(resolveAssetPath('../secret.txt')).toBeNull();
    expect(resolveAssetPath('./../../secret.txt')).toBeNull();
    expect(resolveAssetPath('.')).toBeNull();
    expect(resolveAssetPath('')).toBeNull();
  });
});
