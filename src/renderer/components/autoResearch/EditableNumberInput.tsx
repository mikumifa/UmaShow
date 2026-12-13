/* eslint-disable react/jsx-props-no-spreading */
import { ComponentPropsWithoutRef, useState } from 'react';

type EditableNumberInputProps = Omit<
  ComponentPropsWithoutRef<'input'>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'inputMode'
> & {
  value: number;
  integer?: boolean;
  onValueChange: (value: number) => void;
};

const finiteBound = (value: string | number | undefined) => {
  if (value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

export default function EditableNumberInput({
  value,
  integer = false,
  onValueChange,
  min,
  max,
  onBlur,
  onKeyDown,
  ...inputProps
}: EditableNumberInputProps) {
  // An empty string is a valid edit. Only null means to show the saved value.
  const [draft, setDraft] = useState<string | null>(null);
  const minimum = finiteBound(min) ?? Number.NEGATIVE_INFINITY;
  const maximum = finiteBound(max) ?? Number.POSITIVE_INFINITY;
  const normalize = (number: number) =>
    Math.min(maximum, Math.max(minimum, integer ? Math.trunc(number) : number));

  return (
    <input
      {...inputProps}
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(event) => {
        const { value: text, valueAsNumber: parsed } = event.currentTarget;
        setDraft(text);
        if (Number.isFinite(parsed) && parsed === normalize(parsed)) {
          if (parsed !== value) onValueChange(parsed);
        }
      }}
      onBlur={(event) => {
        const parsed = event.currentTarget.valueAsNumber;
        setDraft(null);
        if (Number.isFinite(parsed)) {
          const next = normalize(parsed);
          if (next !== value) onValueChange(next);
        }
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        onKeyDown?.(event);
      }}
    />
  );
}
