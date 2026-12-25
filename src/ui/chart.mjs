import { $, keys, names, colors, sum, el, bindTooltip } from "./dom.mjs";
import { palette } from "./palette.mjs";

export function renderChart(data) {
  const count = data.buckets.length;
  const mode = $("chartMode").value;
  const ranked =
    mode === "tokens"
      ? []
      : [...data[mode]].sort(
          (a, b) => b.tokens.total - a.tokens.total || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
        );
  renderLegend(data, mode, ranked);

  const ms = data.buckets[0].end - data.buckets[0].start;

  $("bucket").textContent =
    ms < 3600000
      ? Math.round(ms / 60000) + " min / bar"
      : ms < 86400000
        ? (ms / 3600000).toFixed(1) + " h / bar"
        : (ms / 86400000).toFixed(1) + " d / bar";

  const max = Math.max(1, ...data.buckets.map((b) => b.tokens.total));
  const svg = $("chart");

  svg.replaceChildren();

  for (let i = 0; i < count; i++) {
    renderBucket(svg, data.buckets[i], mode, ranked, i, count, max);
  }

  svg.append(
    shape(
      "text",
      { x: 0, y: 99, fill: "currentColor", "font-size": 9 },
      new Date(data.buckets[0].start).toLocaleDateString()
    ),
    shape("text", { x: 320, y: 99, fill: "currentColor", "font-size": 9, "text-anchor": "end" }, "Now")
  );
}

function renderLegend(data, mode, ranked) {
  const legend = $("legend");

  legend.replaceChildren();
  const labels =
    mode === "tokens"
      ? keys.map((key, j) => ({ name: names[j], color: colors[j], value: data.total[key] }))
      : ranked.map((item, j) => ({
          name: item.name === "Subagent (unspecified)" && mode === "agents" ? "Subagent" : item.name,
          color: palette[j % palette.length],
          value: item.tokens.total
        }));

  for (const item of labels.filter((item) => item.value > 0)) {
    const label = el("span");
    const dot = el("i");

    dot.className = "dot";
    dot.style.background = item.color;
    label.append(dot, document.createTextNode(item.name));
    legend.append(label);
  }
}

function renderBucket(svg, bucket, mode, ranked, i, count, max) {
  const group = shape("g", { tabindex: 0 });
  let y = 80;
  const values = new Map(mode === "tokens" ? [] : (bucket[mode] ?? []));
  const entries =
    mode === "tokens"
      ? keys.map((key, j) => ({ name: names[j], value: bucket.tokens[key], color: colors[j] }))
      : ranked
          .map((item, j) => ({
            name: item.name === "Subagent (unspecified)" && mode === "agents" ? "Subagent" : item.name,
            value: values.get(item.name) ?? 0,
            color: palette[j % palette.length]
          }))
          .filter((item) => item.value > 0);
  const amounts = entries.map((item) => item.value);

  amounts.forEach((value, j) => {
    const height = (75 * value) / max;

    y -= height;
    group.append(
      shape("rect", { x: (i * 320) / count + 1, y, width: 320 / count - 2, height, fill: entries[j].color })
    );
  });

  const detail =
    new Date(bucket.start).toLocaleString() +
    " – " +
    new Date(bucket.end).toLocaleString() +
    " | " +
    entries.map((item) => item.name + ": " + item.value.toLocaleString()).join(" · ") +
    " · Total: " +
    sum(amounts).toLocaleString();

  svg.append(group);
  bindTooltip(
    group,
    () => renderBucketTooltip(detail, entries, amounts),
    detail,
    mode + ":" + bucket.start
  );
}

function renderBucketTooltip(detail, entries, amounts) {
  const period = el("div", detail.split(" | ")[0]);
  const rows = entries.map(({ name, value, color }) => {
    const row = el("div");

    row.className = "row";
    const label = el("span");

    label.className = "tip-label";
    const dot = el("i");

    dot.className = "dot";
    dot.style.background = color;
    label.append(dot, document.createTextNode(name));
    row.append(label, el("span", value.toLocaleString()));

    return row;
  });
  const total = el("div");

  total.className = "row tip-total";
  total.append(el("span", "Total"), el("span", sum(amounts).toLocaleString()));

  return [period, ...rows, total];
}

function shape(tag, attrs, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);

  Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, String(value)));

  if (text) {
    element.textContent = text;
  }

  return element;
}
