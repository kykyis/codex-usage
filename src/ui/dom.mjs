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

let activeTooltipAnchor = null;
let pinned = false;
let pinnedKey = null;
let restoreKey = null;

export function beginTooltipRender() {
  restoreKey = pinnedKey;
  hideTooltip();
}

export function endTooltipRender() { restoreKey = null; }

document.addEventListener("click", event => {
  if (pinned && !activeTooltipAnchor?.contains(event.target)) hideTooltip();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") hideTooltip();
});

export function hideTooltip() {
  activeTooltipAnchor?.setAttribute("data-pinned", "false");
  activeTooltipAnchor = null;
  pinned = false;
  pinnedKey = null;
  const tip = $("tooltip");
  tip.hidden = true;
  tip.replaceChildren();
}

export function bindTooltip(anchor, content, description, key = null) {
  anchor.setAttribute("aria-label", description);
  function position(event) {
    const tip = $("tooltip");
    const rect = anchor.getBoundingClientRect();
    const bounds = tip.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const pointer = !pinned && Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY);
    const x = pointer ? event.clientX : (rect.left + rect.right) / 2;
    const y = pointer ? event.clientY : rect.top;
    const gap = 6;
    const left = pointer ? (x + gap + bounds.width <= width - 8 ? x + gap : x - gap - bounds.width) : x - bounds.width / 2;
    const top = pointer ? (y + gap + bounds.height <= height - 8 ? y + gap : y - gap - bounds.height) : y - gap - bounds.height;
    tip.style.left = Math.max(8, Math.min(left, width - bounds.width - 8)) + "px";
    tip.style.top = Math.max(8, Math.min(top, height - bounds.height - 8)) + "px";
  }
  function show(event) {
    if (pinned && activeTooltipAnchor !== anchor) return;
    if (activeTooltipAnchor !== anchor) {
      hideTooltip();
      activeTooltipAnchor = anchor;
      const tip = $("tooltip");
      tip.append(...content());
      tip.hidden = false;
    }
    position(event);
  }
  function dismiss() {
    if (!pinned && activeTooltipAnchor === anchor) hideTooltip();
  }
  anchor.addEventListener("mouseenter", show);
  anchor.addEventListener("mousemove", event => {
    if (!pinned) show(event);
  });
  anchor.addEventListener("focus", () => show());
  anchor.addEventListener("mouseleave", dismiss);
  anchor.addEventListener("blur", dismiss);
  function toggle() {
    if (pinned && activeTooltipAnchor === anchor) {
      hideTooltip();
      return;
    }
    hideTooltip();
    show();
    pinned = true;
    pinnedKey = key;
    anchor.setAttribute("data-pinned", "true");
    position();
  }
  if (key !== null) anchor.addEventListener("click", toggle);

  anchor.addEventListener("keydown", event => {
    if (event.key === "Escape") hideTooltip();
    if (key !== null && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      toggle();
    }
  });  if (key !== null && key === restoreKey) toggle();
}
