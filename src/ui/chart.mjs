import { $, keys, names, colors, sum, el, bindTooltip } from "./dom.mjs";

export function renderChart(data) {
  const count = data.buckets.length;
  const end = data.updatedAt;
  const ms = data.buckets[0].end - data.buckets[0].start;
  $("bucket").textContent = ms < 3600000 ? Math.round(ms / 60000) + " min / bar" :
    ms < 86400000 ? (ms / 3600000).toFixed(1) + " h / bar" : (ms / 86400000).toFixed(1) + " d / bar";

  const max = Math.max(1, ...data.buckets.map(b => b.tokens.total));
  const svg = $("chart");
  svg.replaceChildren();

  for (let i = 0; i < count; i++) {
    const group = shape("g", { tabindex: 0 });
    let y = 80;
    const amounts = keys.map(key => data.buckets[i].tokens[key]);

    amounts.forEach((value, j) => {
      const height = 75 * value / max;
      y -= height;
      group.append(shape("rect", { x: i * 320 / count + 1, y, width: 320 / count - 2, height, fill: colors[j] }));
    });

    const detail = new Date(end - (count - i) * ms).toLocaleString() + " – " +
      new Date(end - (count - i - 1) * ms).toLocaleString() + " | " +
      names.map((name, j) => name + ": " + amounts[j].toLocaleString()).join(" · ") +
      " · Total: " + sum(amounts).toLocaleString();

    bindTooltip(group, () => {
      const period = el("div", detail.split(" | ")[0]);
      const rows = names.map((name, j) => {
        const row = el("div");
        row.className = "row";
        const label = el("span");
        label.className = "tip-label";
        const dot = el("i");
        dot.className = "dot";
        dot.style.background = colors[j];
        label.append(dot, document.createTextNode(name));
        row.append(label, el("span", amounts[j].toLocaleString()));
        return row;
      });
      const total = el("div");
      total.className = "row tip-total";
      total.append(el("span", "Total"), el("span", sum(amounts).toLocaleString()));
      return [period, ...rows, total];
    }, detail, true);
    svg.append(group);
  }

  svg.append(
    shape("text", { x: 0, y: 99, fill: "currentColor", "font-size": 9 }, new Date(data.buckets[0].start).toLocaleDateString()),
    shape("text", { x: 320, y: 99, fill: "currentColor", "font-size": 9, "text-anchor": "end" }, "Now")
  );
}

function shape(tag, attrs, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, String(value)));
  if (text) element.textContent = text;
  return element;
}
