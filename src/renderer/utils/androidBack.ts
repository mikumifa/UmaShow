import { useEffect, useRef } from 'react';

export const ANDROID_BACK_PRIORITY = {
  TAB: 0,
  SUBPAGE: 10,
  MODAL: 20,
  SHEET: 30,
} as const;

export type AndroidBackHandler = () => boolean | void;

type AndroidBackEntry = {
  id: number;
  priority: number;
  handler: AndroidBackHandler;
};

let nextEntryId = 1;
const entries: AndroidBackEntry[] = [];
let listenerAttached = false;
let webBridgeEnabled = false;
let webBridgeAttached = false;
let webGuardResyncTimer: number | null = null;

function ensureWebHistoryGuard() {
  if (
    !webBridgeEnabled ||
    typeof window === 'undefined' ||
    entries.length === 0
  ) {
    return;
  }
  const currentState = window.history.state as Record<string, unknown> | null;
  if (currentState && currentState.__autoumaBackGuard === true) return;
  try {
    window.history.pushState(
      { ...(currentState || {}), __autoumaBackGuard: true },
      '',
      window.location.href,
    );
  } catch {
    // Ignore history restrictions in sandboxed/file origins.
  }
}

function handleWebPopState() {
  if (!webBridgeEnabled || entries.length === 0) return;
  const backEvent = new Event('autouma:back', { cancelable: true });
  window.dispatchEvent(backEvent);
  if (webGuardResyncTimer !== null) {
    window.clearTimeout(webGuardResyncTimer);
  }
  webGuardResyncTimer = window.setTimeout(() => {
    webGuardResyncTimer = null;
    if (entries.length > 0) {
      ensureWebHistoryGuard();
    }
  }, 0);
}

function handleBackEvent(event: Event) {
  if (event.defaultPrevented || entries.length === 0) return;
  const ordered = [...entries].sort(
    (left, right) => right.priority - left.priority || right.id - left.id,
  );
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index];
    const result = entry.handler();
    if (result !== false) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
  }
}

function syncWindowListener() {
  if (typeof window === 'undefined') return;
  if (entries.length > 0 && !listenerAttached) {
    window.addEventListener('autouma:back', handleBackEvent, true);
    listenerAttached = true;
  } else if (entries.length === 0 && listenerAttached) {
    window.removeEventListener('autouma:back', handleBackEvent, true);
    listenerAttached = false;
  }
  if (entries.length > 0) {
    ensureWebHistoryGuard();
  }
}

/**
 * Bridge mobile browser back gestures (`popstate`) into the `autouma:back`
 * LIFO stack using a single history sentinel while modals/subpages are open.
 */
export function installWebBackBridge(): () => void {
  if (typeof window === 'undefined') return () => {};
  webBridgeEnabled = true;
  if (!webBridgeAttached) {
    window.addEventListener('popstate', handleWebPopState);
    webBridgeAttached = true;
  }
  ensureWebHistoryGuard();
  return () => {
    webBridgeEnabled = false;
    if (webGuardResyncTimer !== null) {
      window.clearTimeout(webGuardResyncTimer);
      webGuardResyncTimer = null;
    }
    if (webBridgeAttached) {
      window.removeEventListener('popstate', handleWebPopState);
      webBridgeAttached = false;
    }
  };
}

export function registerAndroidBackHandler(
  handler: AndroidBackHandler,
  priority: number = ANDROID_BACK_PRIORITY.MODAL,
): () => void {
  const entry: AndroidBackEntry = {
    id: nextEntryId,
    priority,
    handler,
  };
  nextEntryId += 1;
  entries.push(entry);
  syncWindowListener();
  return () => {
    const index = entries.indexOf(entry);
    if (index >= 0) entries.splice(index, 1);
    syncWindowListener();
  };
}

/**
 * Register a handler on the LIFO Android back stack (`autouma:back`).
 * Higher priorities run first; equal priorities run in strict LIFO order
 * (most recently opened overlay first), unaffected by component re-renders.
 */
export function useAndroidBack(
  enabled: boolean,
  handler: AndroidBackHandler,
  priority: number = ANDROID_BACK_PRIORITY.MODAL,
) {
  const handlerRef = useRef<AndroidBackHandler>(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return undefined;
    return registerAndroidBackHandler(() => handlerRef.current(), priority);
  }, [enabled, priority]);
}

export function resetAndroidBackHandlersForTests() {
  entries.length = 0;
  webBridgeEnabled = false;
  if (webGuardResyncTimer !== null) {
    window.clearTimeout(webGuardResyncTimer);
    webGuardResyncTimer = null;
  }
  if (typeof window !== 'undefined' && webBridgeAttached) {
    window.removeEventListener('popstate', handleWebPopState);
    webBridgeAttached = false;
  }
  syncWindowListener();
}
