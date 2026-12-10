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

export function hideTooltip() {
  const tip = $("tooltip");
  tip.hidden = true;
  tip.replaceChildren();
}

export function bindTooltip(anchor, content, description) {
  anchor.setAttribute("aria-label", description);
  function show() {
    const tip = $("tooltip");
    tip.replaceChildren();
    tip.append(...content());
    tip.hidden = false;
    const rect = anchor.getBoundingClientRect();
    const bounds = tip.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const left = Math.max(8, Math.min(rect.left, width - bounds.width - 8));
    const top = rect.top >= bounds.height + 8
      ? rect.top - bounds.height - 6
      : Math.max(8, Math.min(rect.bottom + 6, height - bounds.height - 8));
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }
  anchor.addEventListener("mouseenter", show);
  anchor.addEventListener("focus", show);
  anchor.addEventListener("mouseleave", hideTooltip);
  anchor.addEventListener("blur", hideTooltip);
  anchor.addEventListener("keydown", event => {
    if (event.key === "Escape") hideTooltip();
  });
}
