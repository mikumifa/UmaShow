import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppMenuBar from './AppMenuBar';

jest.mock('renderer/components/trainingHistory/AssetIcon', () => ({
  __esModule: true,
  default: () => <span data-testid="asset-icon" />,
}));

jest.mock('renderer/components/UmaAiSettingsDialog', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('renderer/components/MonteCarloProvider', () => ({
  useMonteCarloRecommendation: () => ({
    settings: { enabled: false },
  }),
}));

describe('AppMenuBar', () => {
  const originalElectron = (window as any).electron;

  afterEach(() => {
    (window as any).electron = originalElectron;
  });

  it('reserves macOS traffic light inset when windowed and removes it in full screen', async () => {
    let fullScreenListener: ((fullScreen: boolean) => void) | null = null;
    (window as any).electron = {
      appShell: {
        platform: 'darwin',
        getInfo: jest.fn().mockResolvedValue({
          version: '1.4.55',
          platform: 'darwin',
          serverPort: 4693,
          serverPortOptions: [4693],
          development: false,
          maximized: false,
          fullScreen: false,
        }),
        setServerPort: jest.fn(),
        toggleFullScreen: jest.fn(),
        minimize: jest.fn(),
        toggleMaximize: jest.fn(),
        close: jest.fn(),
        onMaximizedChanged: jest.fn(() => () => undefined),
        onFullScreenChanged: jest.fn((cb: (fullScreen: boolean) => void) => {
          fullScreenListener = cb;
          return () => {
            fullScreenListener = null;
          };
        }),
        checkForUpdates: jest.fn(),
        openExternal: jest.fn(),
      },
    };

    const { container } = render(
      <MemoryRouter>
        <AppMenuBar />
      </MemoryRouter>,
    );

    const header = container.querySelector('header');
    expect(header).toHaveClass('pl-[86px]');
    expect(header).not.toHaveClass('pl-2');
    expect(screen.queryByLabelText('关闭窗口')).not.toBeInTheDocument();

    await waitFor(() => expect(fullScreenListener).not.toBeNull());

    act(() => {
      fullScreenListener?.(true);
    });
    expect(header).toHaveClass('pl-2');
    expect(header).not.toHaveClass('pl-[86px]');

    act(() => {
      fullScreenListener?.(false);
    });
    expect(header).toHaveClass('pl-[86px]');
  });

  it('keeps standard padding and custom window controls on Windows', async () => {
    (window as any).electron = {
      appShell: {
        platform: 'win32',
        getInfo: jest.fn().mockResolvedValue({
          version: '1.4.55',
          platform: 'win32',
          serverPort: 4693,
          serverPortOptions: [4693],
          development: false,
          maximized: false,
          fullScreen: false,
        }),
        setServerPort: jest.fn(),
        toggleFullScreen: jest.fn(),
        minimize: jest.fn(),
        toggleMaximize: jest.fn(),
        close: jest.fn(),
        onMaximizedChanged: jest.fn(() => () => undefined),
        onFullScreenChanged: jest.fn(() => () => undefined),
        checkForUpdates: jest.fn(),
        openExternal: jest.fn(),
      },
    };

    const { container } = render(
      <MemoryRouter>
        <AppMenuBar />
      </MemoryRouter>,
    );

    const header = container.querySelector('header');
    expect(header).toHaveClass('pl-2');
    expect(header).not.toHaveClass('pl-[86px]');
    expect(await screen.findByLabelText('关闭窗口')).toBeInTheDocument();
  });
});
