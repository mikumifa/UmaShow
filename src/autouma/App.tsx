import { AliveScope } from 'react-activation';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import 'tailwindcss/tailwind.css';
import 'renderer/styles/typography.css';
import 'renderer/styles/motion.css';
import 'renderer/styles/clay.css';
import { installWebBackBridge } from 'renderer/utils/androidBack';
import { useAppMotion } from 'renderer/utils/motion';
import AutoResearch from 'renderer/ui/AutoResearch';
import WebAutoUma from './WebAutoUma';

function WebAutoUmaRoute() {
  return <WebAutoUma />;
}

export default function AutoUmaApp() {
  useAppMotion();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return installWebBackBridge();
    }
    if (Capacitor.getPlatform() !== 'android') return undefined;
    let active = true;
    let removeListener: (() => Promise<void>) | undefined;
    void CapacitorApp.addListener('backButton', () => {
      const backEvent = new Event('autouma:back', { cancelable: true });
      if (!window.dispatchEvent(backEvent)) return;
      void CapacitorApp.exitApp();
    }).then((listener) => {
      if (!active) {
        void listener.remove();
        return;
      }
      removeListener = () => listener.remove();
    });
    return () => {
      active = false;
      if (removeListener) void removeListener();
    };
  }, []);

  return (
    <div className="autouma-shell flex min-h-0 flex-col overflow-hidden bg-white font-sans">
      <style>
        {`
          html[data-autouma] {
            --autouma-safe-top: max(env(safe-area-inset-top, 0px), var(--autouma-native-safe-top, 0px));
            --autouma-safe-right: max(env(safe-area-inset-right, 0px), var(--autouma-native-safe-right, 0px));
            --autouma-safe-bottom: max(env(safe-area-inset-bottom, 0px), var(--autouma-native-safe-bottom, 0px));
            --autouma-safe-left: max(env(safe-area-inset-left, 0px), var(--autouma-native-safe-left, 0px));
            -webkit-text-size-adjust: 100%;
            text-size-adjust: 100%;
          }
          html, body, #root { height: 100%; min-height: 0; overflow: hidden; }
          html[data-autouma], html[data-autouma] body, html[data-autouma] #root {
            background: var(--uma-clay-chrome);
            overscroll-behavior: none;
            touch-action: manipulation;
          }
          body { margin: 0; background: var(--uma-clay-chrome); }
          img { -webkit-user-drag: none; }
          input, select, textarea, [contenteditable='true'] {
            pointer-events: auto;
          }
          input:not([type]),
          input[type='text'],
          input[type='search'],
          input[type='email'],
          input[type='url'],
          input[type='tel'],
          input[type='password'],
          input[type='number'],
          input[type='date'],
          input[type='time'],
          input[type='datetime-local'],
          input[type='month'],
          input[type='week'],
          textarea,
          [contenteditable='true'] {
            user-select: text !important;
            -webkit-user-select: text !important;
            -webkit-touch-callout: default;
          }
          .autouma-shell { width: 100%; height: 100vh; height: 100dvh; }
          .autouma-header {
            height: calc(2.5rem + var(--autouma-safe-top));
            padding-top: var(--autouma-safe-top);
            padding-right: calc(.75rem + var(--autouma-safe-right));
            padding-left: calc(.75rem + var(--autouma-safe-left));
          }
          .autouma-content {
            padding-right: var(--autouma-safe-right);
            padding-bottom: var(--autouma-safe-bottom);
            padding-left: var(--autouma-safe-left);
            background: var(--uma-clay-canvas);
          }
          .autouma-content .min-h-screen {
            min-height: calc(100dvh - 2.5rem - var(--autouma-safe-top) - var(--autouma-safe-bottom));
          }
          .autouma-content .h-screen {
            height: calc(100dvh - 2.5rem - var(--autouma-safe-top) - var(--autouma-safe-bottom));
          }

          @media (max-width: 639px) {
            .autouma-header {
              height: calc(3rem + var(--autouma-safe-top));
              padding-right: calc(.625rem + var(--autouma-safe-right));
              padding-left: calc(.75rem + var(--autouma-safe-left));
            }
            .autouma-brand {
              font-size: 0.9375rem;
              letter-spacing: -0.01em;
            }
            .autouma-actions {
              gap: 0.375rem;
              overflow: hidden;
            }
            .autouma-content:has(> .autoResearchPage) {
              display: flex;
              flex-direction: column;
              overflow: hidden;
              padding-right: 0;
              padding-bottom: 0;
              padding-left: 0;
            }
            .autouma-content > .autoResearchPage {
              flex: 1 1 0%;
              min-height: 0;
            }
            html[data-autouma]:has(
                .autoResearchNestedView,
                .autoResearchStandaloneView,
                .autoResearchHideMobileHeader,
                .autoResearchLoginSettingsOverlay,
                .successionPickerOverlay:not(.successionPickerCompactOverlay)
              )
              .autouma-header {
              display: none;
            }
            html[data-autouma]:has(
                .autoResearchStandaloneView,
                .autoResearchHideMobileHeader
              )
              .autouma-content {
              padding-top: var(--autouma-safe-top);
            }
            .autouma-content .min-h-screen {
              min-height: calc(100dvh - 3rem - var(--autouma-safe-top) - var(--autouma-safe-bottom));
            }
            .autouma-content .h-screen {
              height: calc(100dvh - 3rem - var(--autouma-safe-top) - var(--autouma-safe-bottom));
            }
          }

          @media (max-width: 639px), (pointer: coarse) {
            /* Keep all editable controls >= 16px so iOS WebKit never auto-zooms on focus. */
            html[data-autouma]
              :is(
                input:not([type='checkbox']):not([type='radio']):not(
                    [type='range']
                  ):not([type='color']):not([type='file']):not(
                    [type='button']
                  ):not([type='submit']):not([type='reset']),
                select,
                textarea,
                [contenteditable='true']
              ) {
              font-size: 16px;
            }
            html[data-autouma] button,
            html[data-autouma] [role='button'],
            html[data-autouma] [role='tab'],
            html[data-autouma] nav,
            html[data-autouma] label,
            html[data-autouma] summary,
            html[data-autouma] select,
            html[data-autouma] option,
            html[data-autouma] input[type='button'],
            html[data-autouma] input[type='submit'],
            html[data-autouma] input[type='reset'],
            html[data-autouma] input[type='checkbox'],
            html[data-autouma] input[type='radio'],
            html[data-autouma] input[type='range'],
            html[data-autouma] input[type='color'],
            html[data-autouma] .cursor-pointer {
              user-select: none !important;
              -webkit-user-select: none !important;
              -webkit-touch-callout: none;
            }
          }
        `}
      </style>
      <HashRouter>
        <AliveScope>
          <header className="autouma-header relative z-30 flex h-10 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3">
            <div
              className="autouma-brand flex shrink-0 items-center gap-2"
              title="AutoUma"
            >
              <img
                src="./app-icons/favicon-32.png"
                alt="AutoUma"
                className="h-7 w-7 rounded-lg object-contain sm:h-8 sm:w-8"
              />
              <div
                id="app-page-title"
                className="autouma-page-title truncate text-data font-bold text-slate-800 sm:hidden"
              />
            </div>
            <div
              id="app-page-actions"
              className="autouma-actions flex min-w-0 flex-1 items-center justify-end gap-1 overflow-x-auto"
            />
            <div
              id="app-page-secondary-tabs"
              className="pointer-events-none absolute left-0 top-[calc(100%-1px)] z-20"
            />
            <div
              id="app-page-tabs"
              className="pointer-events-none absolute left-1/2 top-[calc(100%-1px)] z-20 -translate-x-1/2"
            />
            <div
              id="app-page-context-actions"
              className="pointer-events-none absolute right-0 top-[calc(100%-1px)] z-20"
            />
          </header>
          <main className="autouma-content min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
            <Routes>
              <Route
                path="/"
                element={
                  __AUTOUMA_NATIVE__ ? <AutoResearch /> : <WebAutoUmaRoute />
                }
              />
              <Route
                path="/auto-research"
                element={
                  __AUTOUMA_NATIVE__ ? <AutoResearch /> : <WebAutoUmaRoute />
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </AliveScope>
      </HashRouter>
    </div>
  );
}
