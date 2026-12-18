const formatNumber = (n) => Number(n).toLocaleString("en-AU", { maximumFractionDigits: 2 }),
  formatTime = (n) =>
    String(Math.floor(n / 60) % 24).padStart(2, "0") +
    ":" +
    String(Math.round(n % 60)).padStart(2, "0"),
  minutes = (s) => (s ? +s.slice(0, 2) * 60 + +s.slice(3) : 0);
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0),
  uniq = (a) => [...new Set(a)],
  clone = (a) => JSON.parse(JSON.stringify(a));
let planningDay = "16 Dec 2026";

export { clone, formatNumber, formatTime, minutes, planningDay, sum, uniq };

export function setPlanningDay(date) {
  planningDay = new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
}
