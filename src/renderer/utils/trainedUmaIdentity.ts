// Dashboard uses viewer 0 for owned horses; packets include the actual viewer.
export function sameTrainedUmaInstance(left: string, right: string): boolean {
  if (left === right) return true;
  const ownKey = /^own:(\d+):([1-9]\d*)$/;
  const a = ownKey.exec(left);
  const b = ownKey.exec(right);
  return Boolean(a && b && a[2] === b[2] && (a[1] === '0' || b[1] === '0'));
}
