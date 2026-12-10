export const $ = id => document.getElementById(id);
export const names = ["Input", "Cached", "Output", "Reasoning"];
export const colors = ["#60A5FA", "#A78BFA", "#34D399", "#FBBF24"];
export const keys = ["input", "cached", "output", "reasoning"];
export const pct = n => n.toFixed(1) + "%";
export const sum = a => a.reduce((x,y) => x+y, 0);

export function el(tag, txt) {
  const e = document.createElement(tag);
  if (txt !== undefined) e.textContent = txt;
  return e;
}

export function bar(parent, width, color) {
  const e = el("div");
  e.className = "fill";
  e.style.width = width + "%";
  e.style.background = color;
  parent.append(e);
}
