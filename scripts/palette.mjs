const fixed = [
  "#EF5350",
  "#66BB6A",
  "#42A5F5",
  "#FFCA28",
  "#AB47BC",
  "#26C6DA",
  "#FF7043",
  "#EC407A",
  "#9CCC65",
  "#7986CB"
];

function hex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const channel = (n) => {
    const k = (n + h / 30) % 12;

    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };

  return ("#" + channel(0) + channel(8) + channel(4)).toUpperCase();
}

function lab(color) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;

    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

const distance = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export function generatePalette(count = 1000) {
  const colors = [...fixed];
  const seen = new Set(colors);
  const candidates = [];

  for (let h = 0; h < 360; h += 5) {
    for (let s = 50; s <= 90; s += 10) {
      for (let l = 40; l <= 70; l += 10) {
        const color = hex(h, s / 100, l / 100);

        if (seen.has(color)) {
          continue;
        }

        seen.add(color);
        candidates.push({ color, point: lab(color), min: Infinity });
      }
    }
  }

  if (!Number.isInteger(count) || count < 0 || count > seen.size) {
    throw RangeError("Invalid palette size");
  }

  function update(point) {
    for (const c of candidates) {
      c.min = Math.min(c.min, distance(c.point, point));
    }
  }

  for (const color of fixed) {
    update(lab(color));
  }

  while (colors.length < count) {
    let best = 0;

    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].min > candidates[best].min) {
        best = i;
      }
    }

    const [chosen] = candidates.splice(best, 1);

    colors.push(chosen.color);
    update(chosen.point);
  }

  return colors.slice(0, count);
}
