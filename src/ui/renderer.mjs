import { $, keys, names, colors, pct, el, bar, bindTooltip, hideTooltip, beginTooltipRender, endTooltipRender } from "./dom.mjs";
import { formatTokens as fmt } from "./format.mjs";
import { renderChart } from "./chart.mjs";

const scopeNames = ["Current session", "Current project", "All projects"];

function breakdown(id, entries, outdated = []) {
  const parent = $(id);
  parent.replaceChildren();

  for (const item of entries) {
    const entry = el("div");
    entry.className = "entry";
    const row = el("div");
    row.className = "row";
    const label = el("span", id === "agents" && item.name === "Subagent (unspecified)" ? "Subagent" : item.name);
    const stale = outdated.includes(item.name);
    if (stale) label.style.color = "var(--warn)";

    row.append(label, el("span", fmt(item.tokens.total) + " · " + (item.share === null ? "—" : pct(item.share))));
    const track = el("div");
    track.className = "track";
    bar(track, item.share ?? 0, stale ? "var(--warn)" : "#64748B");
    entry.append(row, track);
    parent.append(entry);
  }
}

function renderMetrics(data) {
  const values = keys.map(key => data.total[key]);
  const total = data.total.total;

  $("total").textContent = fmt(total);
  $("stack").replaceChildren();
  $("metrics").replaceChildren();
  $("legend").replaceChildren();

  names.forEach((name, i) => {
    bar($("stack"), total ? 100 * values[i] / total : 0, colors[i]);
    const row = el("div");
    row.className = "metric";
    const label = el("span");
    const dot = el("i");
    dot.className = "dot";
    dot.style.background = colors[i];
    label.append(dot, document.createTextNode(name));

    if (i === 0 || i === 2) {
      const info = el("button", "ⓘ");
      info.className = "info";
      info.setAttribute("type", "button");
      const description = i === 0 ? "Input tokens excluding cached tokens." : "Output tokens excluding reasoning tokens.";
      bindTooltip(info, () => [el("span", description)], description);
      label.append(info);
    }

    row.append(label, el("strong", fmt(values[i])));
    $("metrics").append(row);
    const legend = el("span");
    legend.append(dot.cloneNode(), document.createTextNode(name));
    $("legend").append(legend);
  });
}

export function render(data) {
  beginTooltipRender();
  const scope = $("scope").selectedIndex;
  $("scopeName").textContent = scopeNames[scope];
  renderMetrics(data);

  const hit = data.cacheHitRatio;
  $("hit").textContent = hit === null ? "—" : pct(hit);
  $("hitBar").style.width = (hit ?? 0) + "%";

  $("context").hidden = scope !== 0;
  const ctx = data.context;
  $("context").querySelector(".row span").textContent = ctx ?
    fmt(ctx.used) + " / " + fmt(ctx.capacity) + " · " + ctx.percent + "%" : "Unavailable";
  $("context").querySelector(".fill").style.width = (ctx?.percent ?? 0) + "%";

  renderChart(data);
  endTooltipRender();
  breakdown("agents", data.agents);
  breakdown("models", data.models, data.outdatedModels ?? []);
  $("modelCount").textContent = data.models.length + " models";
  $("warning").hidden = !data.outdatedModels?.length;
  $("warning").textContent = data.outdatedModels?.length ? "⚠ Outdated model detected · newer catalog version available" : "";
}

export function clear() {
  $("warning").hidden = true;
  $("warning").textContent = "";
  $("scopeName").textContent = scopeNames[$("scope").selectedIndex];

  for (const id of ["total", "hit", "bucket", "modelCount"]) $(id).textContent = "—";
  for (const id of ["stack", "metrics", "chart", "agents", "models", "legend"]) $(id).replaceChildren();

  hideTooltip();
  $("hitBar").style.width = "0%";
  $("context").hidden = true;
  $("context").querySelector(".row span").textContent = "Unavailable";
  $("context").querySelector(".fill").style.width = "0%";
}
