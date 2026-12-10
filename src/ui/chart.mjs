import { $, keys, names, colors, sum } from "./dom.mjs";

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
    let y = 100;
    const amounts = keys.map(key => data.buckets[i].tokens[key]);

    amounts.forEach((value, j) => {
      const height = 95 * value / max;
      y -= height;
      group.append(shape("rect", { x: i * 320 / count + 1, y, width: 320 / count - 2, height, fill: colors[j] }));
    });

    const detail = new Date(end - (count - i) * ms).toLocaleString() + " – " +
      new Date(end - (count - i - 1) * ms).toLocaleString() + " | " +
      names.map((name, j) => name + ": " + amounts[j].toLocaleString()).join(" · ") +
      " · Total: " + sum(amounts).toLocaleString();

    group.append(shape("title", {}, detail));
    group.addEventListener("mouseenter", () => { $("chartHint").textContent = detail; });
    group.addEventListener("focus", () => { $("chartHint").textContent = detail; });
    svg.append(group);
  }

  svg.append(
    shape("text", { x: 0, y: 119, fill: "currentColor", "font-size": 9 }, new Date(data.buckets[0].start).toLocaleDateString()),
    shape("text", { x: 320, y: 119, fill: "currentColor", "font-size": 9, "text-anchor": "end" }, "Now")
  );
  $("chartHint").textContent = "Hover or focus a bar for details.";
}

function shape(tag, attrs, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, String(value)));
  if (text) element.textContent = text;
  return element;
}
