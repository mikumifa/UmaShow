export const UAF_TARGETS = [
  { index: 1, label: '耐力', min: 600, max: 1400 },
  { index: 3, label: '毅力', min: 1000, max: 1500 },
] as const;

export const defaultUafTargets = () => [0, 0, 0, 1300, 0];

export function normalizeUafTargets(raw: unknown) {
  if (!Array.isArray(raw)) return defaultUafTargets();
  const targets = [0, 0, 0, 0, 0];
  UAF_TARGETS.forEach(({ index, min, max }) => {
    const value = Number(raw[index]);
    if (value >= min && value <= max) {
      targets[index] = Math.round(value / 100) * 100;
    }
  });
  return targets;
}
