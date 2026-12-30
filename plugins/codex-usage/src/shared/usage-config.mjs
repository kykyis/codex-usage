export const scopes = Object.freeze(["Session", "Project", "Global"]);
export const periods = Object.freeze(
  [
    ["1 hour", 3600000, 12],
    ["3 hours", 10800000, 12],
    ["12 hours", 43200000, 18],
    ["24 hours", 86400000, 24],
    ["7 days", 604800000, 24],
    ["30 days", 2592000000, 24],
    ["1 year", 31536000000, 24],
    ["All time", null, 24]
  ].map(([label, duration, buckets]) => Object.freeze({ label, duration, buckets }))
);

export const refreshOptions = Object.freeze(
  [
    [5000, "5s"],
    [30000, "30s"],
    [60000, "1m"],
    [300000, "5m"],
    [900000, "15m"],
    [0, "Sleep"]
  ].map(([value, label]) => Object.freeze({ value, label }))
);

export const defaults = Object.freeze({ scope: "Session", period: "12 hours", refresh: 30000 });
