import { ChevronDown } from 'lucide-react';
import {
  getSupportCardDetailData,
  supportCardName,
} from 'renderer/utils/trainingHistorySupportCard';
import AssetIcon from './AssetIcon';

export default function SupportCardDetail({
  supportCardId,
  limitBreak,
  exp,
}: {
  supportCardId: number;
  limitBreak: number;
  exp: number;
}) {
  const {
    supportCard,
    level,
    maxLevel,
    specialtySummary,
    effectEntries,
    formattedUniqueEntries,
  } = getSupportCardDetailData({
    supportCardId,
    limitBreak,
    exp,
  });

  return (
    <details className="group rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 tabular-nums transition-colors open:bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2.5">
        <AssetIcon
          path={`support_card_s/${supportCardId}.png`}
          alt={supportCardName(supportCardId)}
          className="h-9 w-9 shrink-0 rounded-md object-cover"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-label font-semibold text-slate-800">
            {supportCardName(supportCardId)}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-slate-500">
            <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-200/80">
              Lv.{level}/{maxLevel}
            </span>
            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
              {limitBreak >= 4 ? '满破' : `${limitBreak}破`}
            </span>
            <span>擅长 {specialtySummary.totalRate}%</span>
          </div>
        </div>
        <ChevronDown
          size={14}
          className="shrink-0 text-slate-400 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2">
        <div className="flex flex-wrap gap-1.5 text-caption">
          <span className="rounded-md bg-slate-100/80 px-2 py-0.5 text-slate-700">
            稀有度 {supportCard?.rarity ?? '-'}
          </span>
          <span className="rounded-md bg-slate-100/80 px-2 py-0.5 text-slate-700">
            EXP {exp}
          </span>
          <span className="rounded-md bg-slate-100/80 px-2 py-0.5 text-slate-700">
            擅长率 {specialtySummary.totalRate}%
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5 text-caption">
          {effectEntries.length === 0 ? (
            <span className="rounded-md bg-slate-100/80 px-2 py-0.5 text-slate-400">
              无可见效果
            </span>
          ) : (
            effectEntries.map((item) => (
              <span
                key={`effect-${supportCardId}-${item.type}`}
                className="rounded-md border border-slate-200/70 bg-white px-2 py-0.5 text-slate-700"
              >
                {item.label}{' '}
                <strong className="font-semibold">{item.value}</strong>
              </span>
            ))
          )}
        </div>
        {formattedUniqueEntries.length > 0 && (
          <div className="space-y-1">
            <div className="text-caption font-semibold text-amber-700">
              固有效果
            </div>
            <div className="space-y-1">
              {formattedUniqueEntries.map((item) => (
                <div
                  key={`unique-${supportCardId}-${item.key}`}
                  className="rounded-md border border-amber-200/70 bg-amber-50/80 px-2 py-1 text-caption text-amber-900"
                >
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
