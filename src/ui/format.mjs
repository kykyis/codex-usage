// Compact presentation only; never used for token accounting.
export function formatTokens(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    return "—";
  }

  const units = ["", "K", "M", "B", "T"];
  let unit = 0,
    scale = 1;

  while (unit < units.length - 1 && value >= scale * 1000) {
    unit++;
    scale *= 1000;
  }

  if (unit === 0) {
    return String(value);
  }

  let rounded = Math.round(value / (scale / 100));

  if (rounded >= 100000 && unit < units.length - 1) {
    unit++;
    scale *= 1000;
    rounded = Math.round(value / (scale / 100));
  }

  return String(rounded / 100) + units[unit];
}
