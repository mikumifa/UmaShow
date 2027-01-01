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
  const hasBadges = Boolean(
    row.recommendedChoice ||
      row.needsInGameInspect ||
      row.recommendationDisabled,
  );
  return (
    <section className="us-event" aria-label={row.eventName}>
      <h3>
        <span className="us-event-title">{row.eventName}</span>
        {hasBadges ? (
          <span className="us-event-badges">
            {row.recommendedChoice ? (
              <span className="us-event-badge is-rec">
                推荐 #{row.recommendedChoice}
              </span>
            ) : null}
            {row.needsInGameInspect ? (
              <span className="us-event-badge is-warn">点「i」读收益</span>
            ) : null}
            {row.recommendationDisabled ? (
              <span className="us-event-badge">未开推荐</span>
            ) : null}
          </span>
        ) : row.panelNotice ? (
          <span className="us-event-badges">
            <span className="us-event-badge">{row.panelNotice}</span>
          </span>
        ) : null}
      </h3>
      {options.map((option, index) => {
        const { shared, optional, alternatives } = splitOutcomes(
          option.branches,
        );
        const firstOutcomeLabel =
          optional && shared.length ? '可能额外' : '可能';
        return (
          <div
            key={index}
            className={option.recommended ? 'is-recommended' : undefined}
          >
            {shouldShowEventOptionLabel(option.option) && (
              <b>
                {option.option}
                {option.recommended && (
                  <span className="us-event-opt-rec">推荐</span>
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
