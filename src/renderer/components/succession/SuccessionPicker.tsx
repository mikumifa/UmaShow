/* eslint-disable jsx-a11y/label-has-associated-control, jsx-a11y/no-autofocus, jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-static-element-interactions */
import { ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Star } from 'lucide-react';
import {
  ANDROID_BACK_PRIORITY,
  useAndroidBack,
} from 'renderer/utils/androidBack';
import { useAnimatedDismiss } from 'renderer/utils/motion';

import {
  PlannerButton,
  type PlannerFactor,
  PlannerFactorList,
} from './PlannerComponents';

import 'renderer/ui/SuccessionPlanner.css';

type SuccessionPickerDialogProps = {
  ariaLabel: string;
  title: string;
  description?: string;
  onClose: () => void;
  hideHeader?: boolean;
  eyebrow?: string;
  overlayClassName?: string;
  dialogClassName?: string;
  searchValue?: string;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
  onSearchChange?: (value: string) => void;
  meta?: ReactNode;
  bodyClassName?: string;
  footer?: ReactNode;
  onEscape?: () => void;
  escapePriority?: boolean;
  children: ReactNode;
};

type SuccessionPickerFilterSheetProps = {
  title?: string;
  summary?: ReactNode;
  onClear?: () => void;
  clearLabel?: string;
  children: ReactNode;
};

export function SuccessionPickerFilterSheet({
  title = '筛选条件',
  summary,
  onClear,
  clearLabel = '清空筛选',
  children,
}: SuccessionPickerFilterSheetProps) {
  const [open, setOpen] = useState(false);

  useAndroidBack(open, () => setOpen(false), ANDROID_BACK_PRIORITY.SHEET);

  return (
    <>
      <div className="successionPickerFilterTrigger">
        <span>{summary || '全部结果'}</span>
        <button type="button" onClick={() => setOpen(true)}>
          筛选
        </button>
      </div>
      {open
        ? createPortal(
            <div
              className="successionPickerFilterSheetOverlay"
              onMouseDown={() => setOpen(false)}
            >
              <section
                className="successionPickerFilterSheet"
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <header>
                  <h3>{title}</h3>
                  <button
                    type="button"
                    aria-label="关闭筛选设置"
                    onClick={() => setOpen(false)}
                  >
                    ×
                  </button>
                </header>
                <div className="successionPickerFilterSheetBody">
                  {children}
                </div>
                <footer>
                  {onClear ? (
                    <button
                      type="button"
                      className="secondary"
                      onClick={onClear}
                    >
                      {clearLabel}
                    </button>
                  ) : null}
                  <button type="button" onClick={() => setOpen(false)}>
                    完成
                  </button>
                </footer>
              </section>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function shouldAutoFocusSearchInput(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.dataset.autouma === 'true') return false;
  if (window.matchMedia?.('(pointer: coarse)').matches) return false;
  if (window.matchMedia?.('(max-width: 639px)').matches) return false;
  return true;
}

export function SuccessionPickerDialog({
  ariaLabel,
  title,
  description,
  onClose,
  hideHeader = false,
  eyebrow,
  overlayClassName = '',
  dialogClassName = '',
  searchValue,
  searchPlaceholder,
  searchAriaLabel,
  onSearchChange,
  meta,
  bodyClassName,
  footer,
  onEscape,
  escapePriority = false,
  children,
}: SuccessionPickerDialogProps) {
  const { closing, dismiss } = useAnimatedDismiss(onClose);
  useAndroidBack(
    true,
    () => {
      if (onEscape) onEscape();
      else dismiss(true);
    },
    ANDROID_BACK_PRIORITY.MODAL,
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (escapePriority) event.stopImmediatePropagation();
      if (onEscape) onEscape();
      else dismiss(true);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown, escapePriority);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown, escapePriority);
    };
  }, [dismiss, escapePriority, onEscape]);

  const hasToolbar = onSearchChange || meta;
  const shouldAutoFocusSearch = shouldAutoFocusSearchInput();

  return createPortal(
    <div
      className={`successionPickerTheme successionPickerOverlay ${overlayClassName}`.trim()}
      data-closing={closing || undefined}
      onMouseDown={() => dismiss()}
    >
      <section
        className={`successionPickerDialog ${dialogClassName}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        inert={closing}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {!hideHeader ? (
          <header className="successionPickerHeader">
            <div>
              {eyebrow ? <span>{eyebrow}</span> : null}
              <h3>{title}</h3>
              {description ? <p>{description}</p> : null}
            </div>
            <button
              type="button"
              className="successionPickerClose"
              aria-label="关闭选择界面"
              onClick={() => dismiss()}
            >
              ×
            </button>
          </header>
        ) : null}

        {hasToolbar ? (
          <div className="successionPickerToolbar">
            {onSearchChange ? (
              <label className="successionPickerSearch">
                <input
                  type="text"
                  value={searchValue || ''}
                  autoFocus={shouldAutoFocusSearch}
                  placeholder={searchPlaceholder}
                  aria-label={searchAriaLabel}
                  onChange={(event) =>
                    onSearchChange(event.currentTarget.value)
                  }
                />
              </label>
            ) : null}
            {meta ? <div className="successionPickerMeta">{meta}</div> : null}
          </div>
        ) : null}

        {bodyClassName ? (
          <div className={bodyClassName}>{children}</div>
        ) : (
          children
        )}
        {footer ? (
          <footer className="successionPickerFooter">{footer}</footer>
        ) : null}
      </section>
    </div>,
    document.body,
  );
}

export type SuccessionFactorDetailFactor = PlannerFactor & { stars: number };

export type SuccessionFactorDetailMember = {
  key: string;
  label: string;
  name: string;
  subtitle?: ReactNode;
  portrait: ReactNode;
  factors: SuccessionFactorDetailFactor[];
};

export function SuccessionFactorDetailModal({
  ariaLabel,
  title,
  description,
  members,
  favorite,
  onToggleFavorite,
  onClose,
  onSelect,
}: {
  ariaLabel: string;
  title: string;
  description: string;
  members: SuccessionFactorDetailMember[];
  favorite?: boolean;
  onToggleFavorite?: () => void;
  onClose: () => void;
  onSelect?: () => void;
}) {
  return (
    <SuccessionPickerDialog
      ariaLabel={ariaLabel}
      title={title}
      description={description}
      onClose={onClose}
      escapePriority
      overlayClassName="successionCapturedDetailOverlay"
      dialogClassName="successionCapturedDetailDialog"
    >
      <div className="successionCapturedDetailMembers">
        {members.map((member) => (
          <article key={member.key}>
            <header>
              {member.portrait}
              <span>
                <small>{member.label}</small>
                <strong>{member.name}</strong>
                {member.subtitle ? <em>{member.subtitle}</em> : null}
              </span>
            </header>
            <PlannerFactorList factors={member.factors} />
          </article>
        ))}
      </div>
      <footer className="successionCapturedDetailActions">
        {onToggleFavorite ? (
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={favorite ? '取消收藏' : '收藏种马'}
            title={favorite ? '取消收藏' : '收藏种马'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-label font-semibold transition ${
              favorite
                ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:text-amber-600'
            }`}
          >
            <Star
              size={14}
              className={favorite ? 'fill-amber-400 text-amber-500' : ''}
            />
            {favorite ? '已收藏' : '收藏'}
          </button>
        ) : null}
        <PlannerButton variant="secondary" onClick={onClose}>
          关闭
        </PlannerButton>
        {onSelect ? (
          <PlannerButton variant="primary" onClick={onSelect}>
            选择此马娘
          </PlannerButton>
        ) : null}
      </footer>
    </SuccessionPickerDialog>
  );
}

type SuccessionPickerTriggerProps = {
  label: string;
  selected: boolean;
  required?: boolean;
  disabled?: boolean;
  portrait?: ReactNode;
  children?: ReactNode;
  trailing?: ReactNode;
  titleActions?: ReactNode;
  modeSelector?: ReactNode;
  footer?: ReactNode;
  placeholder?: string;
  onOpen: () => void;
  onClear?: () => void;
};

export function SuccessionPickerTrigger({
  label,
  selected,
  required = false,
  disabled = false,
  portrait,
  children,
  trailing,
  titleActions,
  modeSelector,
  footer,
  placeholder,
  onOpen,
  onClear,
}: SuccessionPickerTriggerProps) {
  return (
    <div
      className={`successionPickerTheme successionUmaSelect ${
        selected ? 'selected' : ''
      }${modeSelector ? ' withModeSelector' : ''}`}
    >
      <div className="successionUmaSelectTitle">
        <span>{!selected && modeSelector ? '未设置' : label}</span>
        {selected && (titleActions || onClear) ? (
          <div className="successionUmaSelectActions">
            {titleActions}
            {onClear ? (
              <button
                type="button"
                onClick={onClear}
                aria-label={`清除${label}`}
              >
                清除
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {(selected || !modeSelector) && (
        <button
          type="button"
          className="successionUmaTrigger"
          aria-label={label}
          disabled={disabled}
          onClick={onOpen}
        >
          {selected ? (
            <>
              {portrait}
              <div className="successionSelectedUma">{children}</div>
              {trailing}
            </>
          ) : (
            <>
              {required ? (
                <span className="successionPortrait empty">+</span>
              ) : null}
              <div className="successionUmaPlaceholder">
                <strong>
                  {placeholder || (required ? '请选择马娘' : '不固定')}
                </strong>
              </div>
            </>
          )}
        </button>
      )}
      {modeSelector}
      {selected ? footer : null}
    </div>
  );
}
