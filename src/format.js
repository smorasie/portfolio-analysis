// Numbers on chart axes: £0, £500, £12.5k, +10%
export const axisGbp = (v) => {
  const n = Math.abs(v);
  return `${v < 0 ? "-" : ""}£${n >= 1000 ? `${Number((n / 1000).toFixed(2))}k` : Number(n.toFixed(2))}`;
};
export const axisPct = (v) => `${v > 0 ? "+" : ""}${Number(v.toFixed(2))}%`;
