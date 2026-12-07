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

const FLOATING_DIALOG_SELECTOR = [
  'dialog[open]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '.successionPickerOverlay',
  '.successionPickerFilterSheetOverlay',
  '.successionInheritanceModalOverlay',
  '.successionCalculationSettingsBackdrop',
  '.autoResearchAccountOverlay',
  '.fixed.inset-0',
].join(', ');

const SEMANTIC_DIALOG_SELECTOR =
  'dialog[open], [role="dialog"], [role="alertdialog"]';

const CLOSE_BUTTON_SYMBOLS = new Set(['×', '✕', '✖', '╳', 'X']);
const NON_CLOSE_ACTION_RE =
  /^(删除|移除|清除|清空|取消收藏|delete|remove|clear)/i;
const CLOSE_LABEL_RE = /^(关闭|close\b)/i;

function isElementVisible(element: Element): boolean {
  if (!element.isConnected) return false;
  if (
    element.closest(
      '[hidden], [inert], [aria-hidden="true"], [data-closing="true"]',
    )
  ) {
    return false;
  }
  if (typeof window !== 'undefined' && window.getComputedStyle) {
    const style = window.getComputedStyle(element);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.pointerEvents === 'none'
    ) {
      return false;
    }
  }
  return true;
}

function getEffectiveZIndex(element: Element): number {
  if (typeof window === 'undefined' || !window.getComputedStyle) return 0;
  let current: Element | null = element;
  while (
    current &&
    current !== document.body &&
    current !== document.documentElement
  ) {
    const parsed = Number.parseInt(window.getComputedStyle(current).zIndex, 10);
    if (Number.isFinite(parsed)) return parsed;
    current = current.parentElement;
  }
  return 0;
}

function getVisibleFloatingDialogs(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  const raw = Array.from(
    document.querySelectorAll<HTMLElement>(FLOATING_DIALOG_SELECTOR),
  ).filter(isElementVisible);

  const deduped = raw.filter((element) => {
    if (element.matches(SEMANTIC_DIALOG_SELECTOR)) return true;
    const innerSemantic = element.querySelector(SEMANTIC_DIALOG_SELECTOR);
    return !(innerSemantic && isElementVisible(innerSemantic));
  });

  return deduped
    .map((element, domOrder) => ({
      element,
      domOrder,
      zIndex: getEffectiveZIndex(element),
    }))
    .sort(
      (left, right) =>
        right.zIndex - left.zIndex || right.domOrder - left.domOrder,
    )
    .map((item) => item.element);
}

function buttonBelongsDirectlyToDialog(
  button: HTMLButtonElement,
  dialog: HTMLElement,
): boolean {
  let parent = button.parentElement;
  while (parent && parent !== dialog) {
    if (parent.matches(FLOATING_DIALOG_SELECTOR)) return false;
    parent = parent.parentElement;
  }
  return parent === dialog;
}

function isInDialogHeader(
  button: HTMLButtonElement,
  dialog: HTMLElement,
): boolean {
  const headerAncestor = button.closest('header, .successionPickerHeader');
  if (headerAncestor && dialog.contains(headerAncestor)) {
    return true;
  }
  const firstChild = dialog.firstElementChild;
  if (firstChild && firstChild.contains(button)) {
    // Handle Tailwind modal wrappers like <div class="fixed inset-0"><div class="card"><div class="header">...
    if (
      firstChild.firstElementChild &&
      firstChild.firstElementChild.contains(button)
    ) {
      return true;
    }
    if (dialog.matches(SEMANTIC_DIALOG_SELECTOR)) {
      return true;
    }
  }
  return false;
}

function isCloseIconButton(button: HTMLButtonElement): boolean {
  const text = (button.textContent || '').trim();
  if (CLOSE_BUTTON_SYMBOLS.has(text)) return true;
  if (!text && button.querySelector('svg.lucide-x')) return true;
  return false;
}

function findDialogCloseButton(dialog: HTMLElement): HTMLButtonElement | null {
  const buttons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>('button'),
  ).filter(
    (button) =>
      !button.disabled &&
      isElementVisible(button) &&
      buttonBelongsDirectlyToDialog(button, dialog),
  );

  const safeButtons = buttons.filter((button) => {
    const label = (
      button.getAttribute('aria-label') ||
      button.getAttribute('title') ||
      ''
    ).trim();
    return !NON_CLOSE_ACTION_RE.test(label);
  });

  const explicitClass = safeButtons.find((button) =>
    button.classList.contains('successionPickerClose'),
  );
  if (explicitClass) return explicitClass;

  const explicitLabel = safeButtons.find((button) => {
    const label = (
      button.getAttribute('aria-label') ||
      button.getAttribute('title') ||
      ''
    ).trim();
    return CLOSE_LABEL_RE.test(label);
  });
  if (explicitLabel) return explicitLabel;

  const headerCloseIcon = safeButtons.find(
    (button) => isInDialogHeader(button, dialog) && isCloseIconButton(button),
  );
  if (headerCloseIcon) return headerCloseIcon;

  const fallbackCancel = safeButtons.find((button) => {
    const text = (button.textContent || '').trim();
    return text === '取消' || text === '关闭';
  });
  return fallbackCancel || null;
}

function hasVisibleFloatingDialog(): boolean {
  return getVisibleFloatingDialogs().length > 0;
}

export function tryCloseTopmostFloatingDialog(): boolean {
  const dialogs = getVisibleFloatingDialogs();
  for (let index = 0; index < dialogs.length; index += 1) {
    const dialog = dialogs[index];
    const closeButton = findDialogCloseButton(dialog);
    if (closeButton) {
      closeButton.click();
      return true;
    }
    if (dialog instanceof HTMLDialogElement && dialog.open) {
      const cancelEvent = new Event('cancel', { cancelable: true });
      if (dialog.dispatchEvent(cancelEvent)) {
        dialog.close();
      }
      return true;
    }
  }
  return false;
}

function ensureWebHistoryGuard() {
  if (
    !webBridgeEnabled ||
    typeof window === 'undefined' ||
    (entries.length === 0 && !hasVisibleFloatingDialog())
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

function runHandlers(ordered: AndroidBackEntry[]): boolean {
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index];
    const result = entry.handler();
    if (result !== false) {
      return true;
    }
  }
  return false;
}

function handleBackEvent(event: Event) {
  if (event.defaultPrevented) return;
  const ordered = [...entries].sort(
    (left, right) => right.priority - left.priority || right.id - left.id,
  );
  const modalAndAbove = ordered.filter(
    (entry) => entry.priority >= ANDROID_BACK_PRIORITY.MODAL,
  );
  const belowModal = ordered.filter(
    (entry) => entry.priority < ANDROID_BACK_PRIORITY.MODAL,
  );

  if (
    runHandlers(modalAndAbove) ||
    tryCloseTopmostFloatingDialog() ||
    runHandlers(belowModal)
  ) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

function ensureWindowListener() {
  if (typeof window === 'undefined' || listenerAttached) return;
  window.addEventListener('autouma:back', handleBackEvent, true);
  listenerAttached = true;
}

/**
 * Dispatch an Android/mobile back action through the unified priority + LIFO
 * stack and floating-dialog fallback. Returns `true` if handled.
 */
export function dispatchAndroidBack(): boolean {
  if (typeof window === 'undefined') return false;
  ensureWindowListener();
  const backEvent = new Event('autouma:back', { cancelable: true });
  return !window.dispatchEvent(backEvent);
}

function handleWebPopState() {
  if (!webBridgeEnabled) return;
  if (entries.length === 0 && !hasVisibleFloatingDialog()) return;
  dispatchAndroidBack();
  if (webGuardResyncTimer !== null) {
    window.clearTimeout(webGuardResyncTimer);
  }
  webGuardResyncTimer = window.setTimeout(() => {
    webGuardResyncTimer = null;
    if (entries.length > 0 || hasVisibleFloatingDialog()) {
      ensureWebHistoryGuard();
    }
  }, 0);
}

function syncWindowListener() {
  ensureWindowListener();
  if (entries.length > 0) {
    ensureWebHistoryGuard();
  }
}

ensureWindowListener();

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
