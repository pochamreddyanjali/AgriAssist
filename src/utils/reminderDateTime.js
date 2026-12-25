const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const wallDateParts = (dateValue) => {
  const match = DATE_PATTERN.exec(dateValue || "");
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
};

const pad = (value) => String(value).padStart(2, "0");

const localWallTimeToDate = (
  dateValue,
  timeValue = "",
  offsetMinutesEastOfUtc
) => {
  const parts = wallDateParts(dateValue);
  if (!parts) return null;

  const timeMatch = timeValue ? TIME_PATTERN.exec(timeValue) : null;
  if (timeValue && !timeMatch) return null;
  const hours = timeMatch ? Number(timeMatch[1]) : 0;
  const minutes = timeMatch ? Number(timeMatch[2]) : 0;

  if (offsetMinutesEastOfUtc !== undefined) {
    if (!Number.isFinite(offsetMinutesEastOfUtc)) return null;
    return new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day, hours, minutes) -
        offsetMinutesEastOfUtc * 60_000
    );
  }

  const localDate = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    hours,
    minutes
  );
  if (
    localDate.getFullYear() !== parts.year ||
    localDate.getMonth() !== parts.month - 1 ||
    localDate.getDate() !== parts.day ||
    localDate.getHours() !== hours ||
    localDate.getMinutes() !== minutes
  ) {
    return null;
  }
  return localDate;
};

export const localDateTimeToBackend = (
  dateValue,
  timeValue = "",
  offsetMinutesEastOfUtc
) => {
  const instant = localWallTimeToDate(
    dateValue,
    timeValue,
    offsetMinutesEastOfUtc
  );
  if (!instant) return null;

  return {
    dueDate: instant.toISOString(),
    dueTime: timeValue
      ? `${pad(instant.getUTCHours())}:${pad(instant.getUTCMinutes())}`
      : null,
  };
};

export const localDateBoundaryToBackend = (
  dateValue,
  endOfDay = false,
  offsetMinutesEastOfUtc
) => {
  const parts = wallDateParts(dateValue);
  if (!parts) return null;
  const timeValue = endOfDay ? "23:59" : "";
  const instant = localWallTimeToDate(
    dateValue,
    timeValue,
    offsetMinutesEastOfUtc
  );
  if (!instant) return null;
  if (endOfDay) instant.setUTCSeconds(59, 999);
  return instant.toISOString();
};

const toLocalParts = (instant, offsetMinutesEastOfUtc) => {
  if (offsetMinutesEastOfUtc !== undefined) {
    const shifted = new Date(
      instant.getTime() + offsetMinutesEastOfUtc * 60_000
    );
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hours: shifted.getUTCHours(),
      minutes: shifted.getUTCMinutes(),
    };
  }
  return {
    year: instant.getFullYear(),
    month: instant.getMonth() + 1,
    day: instant.getDate(),
    hours: instant.getHours(),
    minutes: instant.getMinutes(),
  };
};

export const toLocalReminderFields = (
  dueDateValue,
  dueTimeUtc,
  offsetMinutesEastOfUtc
) => {
  if (!dueDateValue) return { date: "", time: "" };
  const instant = new Date(dueDateValue);
  if (Number.isNaN(instant.getTime())) return { date: "", time: "" };

  const timeMatch = TIME_PATTERN.exec(dueTimeUtc || "");
  const isUtcMidnight =
    instant.getUTCHours() === 0 &&
    instant.getUTCMinutes() === 0 &&
    instant.getUTCSeconds() === 0 &&
    instant.getUTCMilliseconds() === 0;
  const isUtcEndOfDay =
    instant.getUTCHours() === 23 &&
    instant.getUTCMinutes() === 59 &&
    instant.getUTCSeconds() === 59 &&
    instant.getUTCMilliseconds() === 999;
  if (timeMatch && isUtcMidnight) {
    instant.setUTCHours(Number(timeMatch[1]), Number(timeMatch[2]));
  }

  const parts = toLocalParts(instant, offsetMinutesEastOfUtc);
  const useUtcCalendarDate =
    !timeMatch && (isUtcMidnight || isUtcEndOfDay);
  const dateParts = useUtcCalendarDate
    ? {
        year: instant.getUTCFullYear(),
        month: instant.getUTCMonth() + 1,
        day: instant.getUTCDate(),
      }
    : parts;
  const date = `${dateParts.year}-${pad(dateParts.month)}-${pad(dateParts.day)}`;
  const time =
    timeMatch ||
    (!useUtcCalendarDate && (parts.hours !== 0 || parts.minutes !== 0))
      ? `${pad(parts.hours)}:${pad(parts.minutes)}`
      : "";
  return { date, time };
};

export const localDateString = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
