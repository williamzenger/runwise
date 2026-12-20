export const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
// Suggest structured fields for review. Comments never create a confirmed rule.
export function suggestedHours(comment) {
  const day =
    weekdays.find((d) => new RegExp("\\b" + d + "s?\\b", "i").test(comment)) ||
    weekdays["日一二三四五六".indexOf(comment.match(/(?:周|星期)([日一二三四五六])/)?.[1])];
  const match = comment.match(/(?:^|[^0-9])(\d{1,2})[:：]([0-5]\d)\s*(am|pm)?/i);
  if (!day || !match || +match[1] > 23) return null;
  let hour = +match[1];
  if (hour < 12 && (/下午/.test(comment) || match[3]?.toLowerCase() === "pm")) hour += 12;
  if (hour === 12 && match[3]?.toLowerCase() === "am") hour = 0;
  return { day, time: String(hour).padStart(2, "0") + ":" + match[2] };
}
