const timeZoneByCountry: Record<string, string> = {
  AL: "Europe/Tirane",
  AD: "Europe/Andorra",
  AT: "Europe/Vienna",
  BA: "Europe/Sarajevo",
  BE: "Europe/Brussels",
  BG: "Europe/Sofia",
  BY: "Europe/Minsk",
  CH: "Europe/Zurich",
  CY: "Asia/Nicosia",
  CZ: "Europe/Prague",
  DE: "Europe/Berlin",
  DK: "Europe/Copenhagen",
  EE: "Europe/Tallinn",
  ES: "Europe/Madrid",
  FI: "Europe/Helsinki",
  FR: "Europe/Paris",
  GB: "Europe/London",
  GR: "Europe/Athens",
  HR: "Europe/Zagreb",
  HU: "Europe/Budapest",
  IE: "Europe/Dublin",
  IS: "Atlantic/Reykjavik",
  IT: "Europe/Rome",
  LI: "Europe/Vaduz",
  LT: "Europe/Vilnius",
  LU: "Europe/Luxembourg",
  LV: "Europe/Riga",
  MC: "Europe/Monaco",
  MD: "Europe/Chisinau",
  ME: "Europe/Podgorica",
  MK: "Europe/Skopje",
  MT: "Europe/Malta",
  NL: "Europe/Amsterdam",
  NO: "Europe/Oslo",
  PL: "Europe/Warsaw",
  PT: "Europe/Lisbon",
  RO: "Europe/Bucharest",
  RS: "Europe/Belgrade",
  RU: "Europe/Moscow",
  SE: "Europe/Stockholm",
  SI: "Europe/Ljubljana",
  SK: "Europe/Bratislava",
  SM: "Europe/San_Marino",
  TR: "Europe/Istanbul",
  UA: "Europe/Kyiv",
  XK: "Europe/Belgrade",
};

type DateTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function parseDateTime(date: string, time: string): DateTimeParts | null {
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const europeanDateMatch = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if ((!isoDateMatch && !europeanDateMatch) || !timeMatch) return null;

  const parts = {
    year: Number(isoDateMatch?.[1] ?? europeanDateMatch?.[3]),
    month: Number(isoDateMatch?.[2] ?? europeanDateMatch?.[2]),
    day: Number(isoDateMatch?.[3] ?? europeanDateMatch?.[1]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
    second: Number(timeMatch[3] ?? 0),
  };
  const asUtc = new Date(Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  ));
  if (
    parts.month < 1 || parts.month > 12 ||
    parts.hour > 23 || parts.minute > 59 || parts.second > 59 ||
    asUtc.getUTCFullYear() !== parts.year ||
    asUtc.getUTCMonth() + 1 !== parts.month ||
    asUtc.getUTCDate() !== parts.day
  ) return null;

  return parts;
}

function getLocalParts(instant: number, formatter: Intl.DateTimeFormat): DateTimeParts {
  const parts = new Map(
    formatter.formatToParts(new Date(instant))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  return {
    year: parts.get("year") ?? 0,
    month: parts.get("month") ?? 0,
    day: parts.get("day") ?? 0,
    hour: parts.get("hour") ?? 0,
    minute: parts.get("minute") ?? 0,
    second: parts.get("second") ?? 0,
  };
}

function sameDateTime(left: DateTimeParts, right: DateTimeParts) {
  return left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second;
}

function localDateTimeToInstant(date: string, time: string, timeZone: string): number | null {
  const target = parseDateTime(date, time);
  if (!target) return null;

  const targetUtc = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second,
  );
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const offsets = new Set(
    [-12, -6, 0, 6, 12].map((hours) => {
      const sample = targetUtc + hours * 60 * 60 * 1000;
      const local = getLocalParts(sample, formatter);
      return Date.UTC(
        local.year,
        local.month - 1,
        local.day,
        local.hour,
        local.minute,
        local.second,
      ) - sample;
    }),
  );

  const matchingInstants = [...offsets]
    .map((offset) => targetUtc - offset)
    .filter((instant) => sameDateTime(getLocalParts(instant, formatter), target))
    .sort((left, right) => left - right);

  return matchingInstants[0] ?? null;
}

export function timeZoneForCountry(countryCode: string | null | undefined): string {
  return timeZoneByCountry[countryCode?.trim().toUpperCase() ?? ""] ?? "Europe/Kyiv";
}

export function formatEuropeanDate(value: string): string {
  const parsed = parseDateTime(value, "00:00");
  return parsed
    ? `${String(parsed.day).padStart(2, "0")}.${String(parsed.month).padStart(2, "0")}.${parsed.year}`
    : "—";
}

export function toIsoDate(value: string): string | undefined {
  const parsed = parseDateTime(value, "00:00");
  if (!parsed) return undefined;
  return `${parsed.year}-${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`;
}

export function formatEuropeanTime(value: string): string {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match) return value || "—";

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? `${match[1]}:${match[2]}` : "—";
}

export function getTripDurationMinutes(
  departureDate: string,
  departureTime: string,
  departureTimeZone: string,
  arrivalDate: string,
  arrivalTime: string,
  arrivalTimeZone: string,
): number | null {
  const departure = localDateTimeToInstant(departureDate, departureTime, departureTimeZone);
  const arrival = localDateTimeToInstant(arrivalDate, arrivalTime, arrivalTimeZone);
  if (departure === null || arrival === null || arrival <= departure) return null;

  return Math.round((arrival - departure) / 60_000);
}

export function formatTripDuration(minutes: number | null): string {
  if (minutes === null || !Number.isInteger(minutes) || minutes < 0) return "—";
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainingMinutes).padStart(2, "0")}`;
}
