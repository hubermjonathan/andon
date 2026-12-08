export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof weekdays)[number];

const day = 24 * 60;
const minutes = (time: string) => {
  const [hours = 0, mins = 0] = time.split(":").map(Number);
  return hours * 60 + mins;
};
const wrap = (mins: number) => (((mins % day) + day + day / 2) % day) - day / 2;

function local(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    day: part("weekday").toLowerCase() as Weekday,
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

export function within(now: Date, timeZone: string, start: string, end: string, days: Weekday[]) {
  const at = local(now, timeZone);
  const [from, to] = [minutes(start), minutes(end)];
  const inside =
    from < to ? at.minutes >= from && at.minutes < to : from > to && (at.minutes >= from || at.minutes < to);
  return inside && days.includes(at.day);
}

export function next(now: Date, timeZone: string, times: string[], days: Weekday[]) {
  const at = local(now, timeZone).minutes;
  const targets = times.map(minutes).sort((a, b) => a - b);
  for (let offset = 0; offset <= 7; offset++) {
    for (const target of targets) {
      const guess = new Date(now.getTime() + (target - at + offset * day) * 60_000);
      guess.setUTCSeconds(0, 0);
      const time = new Date(guess.getTime() + wrap(target - local(guess, timeZone).minutes) * 60_000);
      if (time > now && days.includes(local(time, timeZone).day)) return time;
    }
  }
  return null;
}
