import assert from "node:assert/strict";
import test from "node:test";

import {
  localDateBoundaryToBackend,
  localDateTimeToBackend,
  toLocalReminderFields,
} from "./reminderDateTime.js";

const IST_OFFSET_MINUTES = 5 * 60 + 30;

test("converts local date and time to UTC and back for IST", () => {
  const payload = localDateTimeToBackend(
    "2026-12-05",
    "09:15",
    IST_OFFSET_MINUTES
  );

  assert.deepEqual(payload, {
    dueDate: "2026-12-05T03:45:00.000Z",
    dueTime: "03:45",
  });
  assert.deepEqual(
    toLocalReminderFields(
      payload.dueDate,
      payload.dueTime,
      IST_OFFSET_MINUTES
    ),
    { date: "2026-12-05", time: "09:15" }
  );
});

test("preserves date-only reminders as local midnight without adding a time", () => {
  const payload = localDateTimeToBackend(
    "2026-12-05",
    "",
    IST_OFFSET_MINUTES
  );

  assert.deepEqual(payload, {
    dueDate: "2026-12-04T18:30:00.000Z",
    dueTime: null,
  });
  assert.deepEqual(
    toLocalReminderFields(payload.dueDate, payload.dueTime, IST_OFFSET_MINUTES),
    { date: "2026-12-05", time: "" }
  );
  assert.deepEqual(
    toLocalReminderFields("2026-12-05T00:00:00.000Z", null, -8 * 60),
    { date: "2026-12-05", time: "" }
  );
  assert.deepEqual(
    toLocalReminderFields("2026-12-05T23:59:59.999Z", null, IST_OFFSET_MINUTES),
    { date: "2026-12-05", time: "" }
  );
});

test("converts local date range boundaries and validates malformed input", () => {
  assert.equal(
    localDateBoundaryToBackend("2026-12-05", false, IST_OFFSET_MINUTES),
    "2026-12-04T18:30:00.000Z"
  );
  assert.equal(
    localDateBoundaryToBackend("2026-12-05", true, IST_OFFSET_MINUTES),
    "2026-12-05T18:29:59.999Z"
  );
  assert.equal(localDateTimeToBackend("2026-02-30", "09:00"), null);
  assert.equal(localDateTimeToBackend("2026-12-05", "25:00"), null);
});
