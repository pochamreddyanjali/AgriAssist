export const formatNotificationTime = (value, now = Date.now()) => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";
  const elapsedMinutes = Math.round((timestamp - now) / 60000);
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (Math.abs(elapsedMinutes) < 60) {
    return formatter.format(elapsedMinutes, "minute");
  }
  const elapsedHours = Math.round(elapsedMinutes / 60);
  if (Math.abs(elapsedHours) < 24) {
    return formatter.format(elapsedHours, "hour");
  }
  return formatter.format(Math.round(elapsedHours / 24), "day");
};

export const unreadBadgeLabel = (count) => {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(count);
};

export const notificationTargetPath = (notification) => {
  const reminderId =
    notification?.reminderId?._id || notification?.reminderId;
  return reminderId
    ? `/reminders?reminderId=${encodeURIComponent(reminderId)}`
    : "/notifications";
};
