import assert from "node:assert/strict";
import test from "node:test";
import {
  formatNotificationTime,
  notificationTargetPath,
  unreadBadgeLabel,
} from "./notificationFormat.js";

test("formats relative times at minute, hour, and day boundaries", () => {
  const now = Date.parse("2026-07-14T12:00:00.000Z");
  assert.equal(
    formatNotificationTime("2026-07-14T11:58:00.000Z", now),
    "2 minutes ago"
  );
  assert.equal(
    formatNotificationTime("2026-07-14T10:00:00.000Z", now),
    "2 hours ago"
  );
  assert.equal(
    formatNotificationTime("2026-07-12T12:00:00.000Z", now),
    "2 days ago"
  );
  assert.equal(formatNotificationTime("invalid", now), "Recently");
});

test("caps the unread badge and hides it at zero", () => {
  assert.equal(unreadBadgeLabel(0), "");
  assert.equal(unreadBadgeLabel(7), "7");
  assert.equal(unreadBadgeLabel(100), "99+");
});

test("targets the reminder deep link when available", () => {
  assert.equal(
    notificationTargetPath({ reminderId: "reminder id" }),
    "/reminders?reminderId=reminder%20id"
  );
  assert.equal(
    notificationTargetPath({ reminderId: { _id: "abc123" } }),
    "/reminders?reminderId=abc123"
  );
  assert.equal(notificationTargetPath({}), "/notifications");
});
