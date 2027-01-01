import {
  groupEventOptionEffects,
  shouldShowEventOptionLabel,
  type EventDetailData,
  type EventGainEffect,
} from 'renderer/components/EventDetailRow';

// Compare the complete effect, including the support card and numeric values.
// Differences between mutually exclusive outcomes must stay in their branches.
function splitOutcomes(branches: EventGainEffect[][]) {
  const keys = branches.map(
    (branch) => new Set(branch.map((effect) => JSON.stringify(effect))),
  );
  const shared = (branches[0] ?? []).filter((effect) =>
    keys.every((set) => set.has(JSON.stringify(effect))),
  );
  const common = new Set(shared.map((effect) => JSON.stringify(effect)));
  const rest = branches.map((branch) =>
    branch.filter((effect) => !common.has(JSON.stringify(effect))),
  );
  return {
    shared,
    optional: rest.some((branch) => !branch.length),
    alternatives: rest.filter((branch) => branch.length),
  };
}

function Effects({ effects }: { effects: EventGainEffect[] }) {
  return (
    <>
      {effects.map((effect, index) => (
        <span className="us-effect" key={index}>
          {effect.context && <b>{effect.context} </b>}
          {effect.label}
          {effect.values.map((segment, i) => (
            <strong key={i} className={segment.tone}>
              {segment.text}
            </strong>
          ))}
        </span>
      ))}
    </>
  );
}

export default function TrainingEvent({ row }: { row: EventDetailData }) {
  const { options } = groupEventOptionEffects(row.options);
  return (
    <section className="us-event" aria-label={row.eventName}>
      <h3>
        {row.eventName}
        {row.panelNotice && (
          <span className="ml-2 inline-block text-caption font-medium">
            {row.panelNotice}
          </span>
        )}
      </h3>
      {options.map((option, index) => {
        const { shared, optional, alternatives } = splitOutcomes(
          option.branches,
        );
        const firstOutcomeLabel =
          optional && shared.length ? '可能额外' : '可能';
        return (
          <div key={index}>
            {shouldShowEventOptionLabel(option.option) && (
              <b>
                {option.option}
                {option.recommended && (
                  <span className="ml-1 text-green-800">推荐</span>
                )}
              </b>
            )}
            <Effects effects={shared} />
            {alternatives.map((branch, i) => (
              <span key={i} className="us-outcome">
                <em>{i ? '或' : firstOutcomeLabel}</em>
                <Effects effects={branch} />
              </span>
            ))}
            {!shared.length && optional && (
              <span>{alternatives.length ? '或无额外变化' : '无额外变化'}</span>
            )}
          </div>
        );
      })}
    </section>
  );
}
