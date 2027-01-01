import type { ReactNode } from 'react';
import AppMenuPortal from 'renderer/components/AppMenuPortal';

type RacePageLayoutProps = {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
};

export const raceHeaderButtonClass =
  'flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-label font-medium text-slate-700 transition-colors hover:bg-black/[0.06] hover:text-slate-950 disabled:cursor-not-allowed disabled:text-slate-400 disabled:opacity-60';

export default function RacePageLayout({
  title,
  actions,
  children,
}: RacePageLayoutProps) {
  return (
    <div
      className="uma-page flex h-full min-h-full flex-col p-3 sm:p-4 xl:px-6"
      aria-label={title}
    >
      {actions ? (
        <AppMenuPortal>
          <div className="flex min-w-0 items-center gap-1.5">{actions}</div>
        </AppMenuPortal>
      ) : null}
      <div className="mx-auto flex min-h-0 w-full max-w-none flex-1 flex-col">
        {children}
      </div>
    </div>
  );
}
