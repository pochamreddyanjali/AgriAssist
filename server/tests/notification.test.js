const assert = require("node:assert/strict");
const test = require("node:test");

const Notification = require("../models/Notification");
const Reminder = require("../models/Reminder");
const protect = require("../middleware/authMiddleware");
const controller = require("../controllers/notificationController");
const {
    getDesiredAlert,
    getScheduledAt,
    syncReminderNotifications,
} = require("../services/notificationService");

const userId = "650000000000000000000001";
const otherUserId = "650000000000000000000002";
const reminderId = "650000000000000000000030";
const notificationId = "650000000000000000000040";

const makeResponse = () => ({
    statusCode: 200,
    body: null,
    status(statusCode) {
        this.statusCode = statusCode;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    },
});

const runHandler = async (handler, overrides = {}) => {
    const req = {
        body: {},
        params: {},
        query: {},
        user: { _id: userId },
        ...overrides,
    };
    const res = makeResponse();
    await handler(req, res);
    return res;
};

const makeQuery = (result) => {
    let rows = result;
    const query = {
        sort(fields) {
            if (Array.isArray(rows)) {
                rows = rows.slice().sort((left, right) => {
                    for (const [field, direction] of Object.entries(fields)) {
                        const leftValue = String(left[field] || "");
                        const rightValue = String(right[field] || "");
                        const order = leftValue.localeCompare(rightValue);
                        if (order) return order * direction;
                    }
                    return 0;
                });
            }
            return query;
        },
        skip(count) {
            if (Array.isArray(rows)) rows = rows.slice(count);
            return query;
        },
        limit(count) {
            if (Array.isArray(rows)) rows = rows.slice(0, count);
            return query;
        },
        select() {
            return query;
        },
        then(resolve, reject) {
            return Promise.resolve(rows).then(resolve, reject);
        },
    };
    return query;
};

const replaceMethod = (t, target, key, replacement) => {
    const original = target[key];
    target[key] = replacement;
    t.after(() => {
        target[key] = original;
    });
};

const makeReminder = (overrides = {}) => ({
    _id: reminderId,
    userId,
    cropId: null,
    title: "Check field",
    description: "Inspect the field",
    activityType: "General",
    dueDate: new Date("2026-07-14T12:00:00.000Z"),
    dueTime: null,
    priority: "High",
    status: "Pending",
    isRecurring: false,
    seriesId: null,
    occurrenceNumber: 1,
    ...overrides,
});

const makeSyncStore = (t, startingReminders = []) => {
    const reminders = [...startingReminders];
    const notifications = new Map();
    let nextNotificationId = 80;

    replaceMethod(t, Reminder, "find", (filter) => {
        const result = reminders.filter((reminder) => {
            if (String(reminder.userId) !== String(filter.userId)) return false;
            if (filter.status && !filter.status.$in.includes(reminder.status)) {
                return false;
            }
            if (
                filter.dueDate &&
                reminder.dueDate > filter.dueDate.$lte
            ) {
                return false;
            }
            if (
                filter._id?.$in &&
                !filter._id.$in.some(
                    (id) => String(id) === String(reminder._id)
                )
            ) {
                return false;
            }
            if (
                filter._id?.$gt &&
                String(reminder._id) <= String(filter._id.$gt)
            ) {
                return false;
            }
            return true;
        });
        return makeQuery(result);
    });
    replaceMethod(t, Notification, "find", (filter) => {
        const result = [...notifications.values()].filter((notification) => {
            if (String(notification.userId) !== String(filter.userId)) {
                return false;
            }
            return (
                notification.reminderId &&
                !notification.archivedAt &&
                !notification.deletedAt
            );
        });
        return makeQuery(result);
    });
    replaceMethod(t, Notification, "updateMany", async (filter, update) => {
        let modifiedCount = 0;
        for (const notification of notifications.values()) {
            if (
                filter._id.$in.some(
                    (id) => String(id) === String(notification._id)
                )
            ) {
                Object.assign(notification, update.$set);
                modifiedCount += 1;
            }
        }
        return { modifiedCount };
    });
    replaceMethod(t, Notification, "updateOne", async (filter, update) => {
        const existing = notifications.get(filter.deduplicationKey);
        if (existing) return { upsertedCount: 0 };
        const notification = {
            ...update.$setOnInsert,
            _id: `6500000000000000000000${nextNotificationId++}`,
            isRead: false,
            archivedAt: null,
            deletedAt: null,
        };
        notifications.set(filter.deduplicationKey, notification);
        return { upsertedCount: 1 };
    });
    replaceMethod(t, Notification, "countDocuments", async (filter) =>
        [...notifications.values()].filter(
            (notification) =>
                String(notification.userId) === String(filter.userId) &&
                !notification.isRead &&
                !notification.archivedAt &&
                !notification.deletedAt
        ).length
    );

    return { reminders, notifications };
};

test("notification model has the requested enums, timestamps, and unique deduplication index", async () => {
    const indexes = Notification.schema.indexes();
    assert.equal(Notification.schema.options.timestamps, true);
    assert.deepEqual(Notification.schema.path("type").enumValues, [
        "reminder_upcoming",
        "reminder_due",
        "reminder_overdue",
        "general",
    ]);
    assert.ok(
        indexes.some(
            ([keys, options]) =>
                keys.userId === 1 &&
                keys.deduplicationKey === 1 &&
                options.unique === true
        )
    );
    assert.ok(
        indexes.some(
            ([keys]) =>
                keys.userId === 1 &&
                keys.archivedAt === 1 &&
                keys.deletedAt === 1 &&
                keys._id === 1
        )
    );
    assert.ok(
        indexes.some(
            ([keys]) =>
                keys.userId === 1 &&
                keys.deletedAt === 1 &&
                keys.createdAt === -1
        )
    );
});

test("classifies upcoming, due, and overdue reminders at the 60-minute threshold", () => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const classifyAt = (offsetMinutes) =>
        getDesiredAlert(
            makeReminder({
                dueDate: new Date(now.getTime() + offsetMinutes * 60000),
            }),
            now
        )?.type;

    assert.equal(classifyAt(24 * 60), "reminder_upcoming");
    assert.equal(classifyAt(0), "reminder_due");
    assert.equal(classifyAt(-59), "reminder_due");
    assert.equal(classifyAt(-60), "reminder_due");
    assert.equal(classifyAt(-61), "reminder_overdue");
    assert.equal(classifyAt(-24 * 60), "reminder_overdue");
    assert.equal(classifyAt(24 * 60 + 1), undefined);
});

test("date-only reminders use their separate UTC dueTime without shifting the date", () => {
    const reminder = makeReminder({
        dueDate: new Date("2026-07-14T00:00:00.000Z"),
        dueTime: "14:35",
    });
    assert.equal(
        getScheduledAt(reminder).toISOString(),
        "2026-07-14T14:35:00.000Z"
    );
    const result = getDesiredAlert(
        reminder,
        new Date("2026-07-14T14:00:00.000Z")
    );
    assert.equal(result.type, "reminder_upcoming");
});

test("completed, skipped, and cancelled reminders do not produce alerts", () => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    for (const status of ["Completed", "Skipped", "Cancelled"]) {
        assert.equal(
            getDesiredAlert(
                makeReminder({ status, dueDate: new Date(now.getTime() - 3_600_000) }),
                now
            ),
            null
        );
    }
});

test("synchronization creates one upcoming notification and repeats idempotently", async (t) => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const reminder = makeReminder({
        dueDate: new Date("2026-07-15T10:00:00.000Z"),
    });
    const store = makeSyncStore(t, [reminder]);

    const first = await syncReminderNotifications(userId, { now });
    const second = await syncReminderNotifications(userId, { now });

    assert.equal(first.generatedCount, 1);
    assert.equal(second.generatedCount, 0);
    assert.equal(store.notifications.size, 1);
    assert.equal(
        [...store.notifications.values()][0].type,
        "reminder_upcoming"
    );
});

test("concurrent synchronization upserts an occurrence only once", async (t) => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const store = makeSyncStore(t, [
        makeReminder({ dueDate: new Date("2026-07-14T12:20:00.000Z") }),
    ]);

    await Promise.all([
        syncReminderNotifications(userId, { now }),
        syncReminderNotifications(userId, { now }),
    ]);

    assert.equal(store.notifications.size, 1);
});

test("synchronization advances through bounded database batches", async (t) => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const reminders = Array.from({ length: 501 }, (_, index) =>
        makeReminder({
            _id: (index + 100).toString(16).padStart(24, "0"),
            dueDate: new Date("2026-07-14T12:20:00.000Z"),
        })
    );
    const store = makeSyncStore(t, reminders);

    const result = await syncReminderNotifications(userId, { now });

    assert.equal(result.scannedCount, 501);
    assert.equal(result.generatedCount, 501);
    assert.equal(store.notifications.size, 501);
});

test("each recurring occurrence gets a distinct notification", async (t) => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const store = makeSyncStore(t, [
        makeReminder({
            _id: reminderId,
            seriesId: reminderId,
            occurrenceNumber: 1,
            dueDate: new Date("2026-07-14T12:20:00.000Z"),
        }),
        makeReminder({
            _id: "650000000000000000000031",
            seriesId: reminderId,
            occurrenceNumber: 2,
            dueDate: new Date("2026-07-14T12:30:00.000Z"),
        }),
    ]);

    const result = await syncReminderNotifications(userId, { now });
    assert.equal(result.generatedCount, 2);
    assert.equal(store.notifications.size, 2);
    assert.deepEqual(
        [...store.notifications.values()]
            .map((notification) => notification.occurrenceNumber)
            .sort(),
        [1, 2]
    );
});

test("rescheduling archives the stale alert and creates one for the new schedule", async (t) => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const reminder = makeReminder({
        dueDate: new Date("2026-07-14T12:20:00.000Z"),
    });
    const store = makeSyncStore(t, [reminder]);
    await syncReminderNotifications(userId, { now });

    reminder.dueDate = new Date("2026-07-14T13:00:00.000Z");
    const result = await syncReminderNotifications(userId, { now });

    assert.equal(result.generatedCount, 1);
    assert.equal(store.notifications.size, 2);
    assert.equal(
        [...store.notifications.values()].filter(
            (notification) => Boolean(notification.archivedAt)
        ).length,
        1
    );
});

test("a soft-deleted notification keeps its deduplication key and is not recreated", async (t) => {
      const now = new Date("2026-07-14T12:00:00.000Z");
      const store = makeSyncStore(t, [
          makeReminder({ dueDate: new Date("2026-07-14T12:20:00.000Z") }),
      ]);
      await syncReminderNotifications(userId, { now });
      const notification = [...store.notifications.values()][0];
      notification.deletedAt = now;

      const result = await syncReminderNotifications(userId, { now });

      assert.equal(result.generatedCount, 0);
      assert.equal(store.notifications.size, 1);
      assert.equal(notification.deletedAt, now);
});

test("removed reminders and terminal states archive existing active alerts", async (t) => {
    const now = new Date("2026-07-14T12:00:00.000Z");
    const reminder = makeReminder({
        dueDate: new Date("2026-07-14T12:20:00.000Z"),
    });
    const store = makeSyncStore(t, [reminder]);
    await syncReminderNotifications(userId, { now });

    reminder.status = "Completed";
    await syncReminderNotifications(userId, { now });
    assert.ok([...store.notifications.values()][0].archivedAt);

    reminder.status = "Pending";
    await syncReminderNotifications(userId, { now });
    store.reminders.splice(0, 1);
    await syncReminderNotifications(userId, { now });
    assert.ok([...store.notifications.values()].every((item) => item.archivedAt));
});

test("notification routes do not permit unauthenticated requests", async () => {
    const req = { headers: {} };
    const res = makeResponse();
    let nextCalled = false;
    await protect(req, res, () => {
        nextCalled = true;
    });
    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
});

test("notification list validates filters and paginates newest-first", async (t) => {
    let capturedFilter;
    let capturedLimit;
    replaceMethod(t, Notification, "find", (filter) => {
        capturedFilter = filter;
        const query = makeQuery([{ _id: notificationId }]);
        const originalLimit = query.limit;
        query.limit = (value) => {
            capturedLimit = value;
            return originalLimit(value);
        };
        return query;
    });
    replaceMethod(t, Notification, "countDocuments", async () => 1);

    const response = await runHandler(controller.getNotifications, {
        query: {
            page: "2",
            limit: "200",
            isRead: "false",
            type: "reminder_due",
        },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(capturedFilter.userId, userId);
    assert.equal(capturedFilter.isRead, false);
    assert.equal(capturedFilter.archivedAt, null);
    assert.equal(capturedFilter.type, "reminder_due");
    assert.equal(capturedLimit, 100);
    assert.equal(response.body.pagination.page, 2);
    assert.equal(response.body.pagination.limit, 100);
});

test("notification list rejects invalid pagination and filters", async () => {
    const invalidPage = await runHandler(controller.getNotifications, {
        query: { page: "0" },
    });
    const invalidFilter = await runHandler(controller.getNotifications, {
        query: { type: "not-a-notification" },
    });
    assert.equal(invalidPage.statusCode, 400);
    assert.equal(invalidFilter.statusCode, 400);
});

test("notification list returns a real empty result without a failure shape", async (t) => {
    replaceMethod(t, Notification, "find", () => makeQuery([]));
    replaceMethod(t, Notification, "countDocuments", async () => 0);

    const response = await runHandler(controller.getNotifications);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.notifications, []);
    assert.equal(response.body.pagination.total, 0);
});

test("unread count is scoped to the authenticated user and active alerts", async (t) => {
    let filter;
    replaceMethod(t, Notification, "countDocuments", async (value) => {
        filter = value;
        return 3;
    });
    const response = await runHandler(controller.getUnreadCount);
    assert.equal(response.body.unreadCount, 3);
    assert.deepEqual(filter, {
        userId,
        isRead: false,
        archivedAt: null,
        deletedAt: null,
    });
});

test("notification lookup and read updates enforce ownership", async (t) => {
    replaceMethod(t, Notification, "findOne", async (filter) =>
        filter.userId === otherUserId ? { _id: notificationId } : null
    );
    const lookup = await runHandler(controller.getNotificationById, {
        params: { id: notificationId },
    });
    assert.equal(lookup.statusCode, 404);

    replaceMethod(t, Notification, "findOneAndUpdate", async () => null);
    const markRead = await runHandler(controller.markNotificationRead, {
        params: { id: notificationId },
    });
    assert.equal(markRead.statusCode, 404);
});

test("marking an owned notification as read is idempotent", async (t) => {
    let updateFilter;
    let updateData;
    replaceMethod(
        t,
        Notification,
        "findOneAndUpdate",
        async (filter, update) => {
            updateFilter = filter;
            updateData = update.$set;
            return { _id: notificationId, isRead: true };
        }
    );
    const response = await runHandler(controller.markNotificationRead, {
        params: { id: notificationId },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(updateFilter.userId, userId);
    assert.equal(updateFilter.isRead, false);
    assert.equal(updateData.isRead, true);
    assert.ok(updateData.readAt instanceof Date);
});

test("read, delete, and clear operations use authenticated ownership filters", async (t) => {
    let updateFilter;
    let updateValue;
    replaceMethod(t, Notification, "updateMany", async (filter, update) => {
        updateFilter = filter;
        updateValue = update;
        return { modifiedCount: 2 };
    });
    replaceMethod(t, Notification, "countDocuments", async () => 0);
    const markAll = await runHandler(controller.markAllNotificationsRead);
    assert.equal(markAll.statusCode, 200);
    assert.equal(updateFilter.userId, userId);
    assert.equal(updateValue.$set.isRead, true);

    let deleteFilter;
    replaceMethod(t, Notification, "findOneAndUpdate", async (filter, update) => {
        deleteFilter = filter;
        assert.ok(update.$set.deletedAt instanceof Date);
        return { _id: notificationId };
    });
    const deleted = await runHandler(controller.deleteNotification, {
        params: { id: notificationId },
    });
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleteFilter.userId, userId);
    assert.equal(deleteFilter.deletedAt, null);

    const cleared = await runHandler(controller.clearReadNotifications);
    assert.equal(cleared.statusCode, 200);
    assert.equal(updateFilter.userId, userId);
    assert.equal(updateFilter.isRead, true);
});

test("notification endpoints reject malformed MongoDB IDs", async () => {
    const response = await runHandler(controller.getNotificationById, {
        params: { id: "invalid" },
    });
    assert.equal(response.statusCode, 400);
});

test("notification synchronization is restricted to the authenticated user", async (t) => {
    makeSyncStore(t, []);
    const response = await runHandler(controller.syncNotifications);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.unreadCount, 0);
});

