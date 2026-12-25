const assert = require("node:assert/strict");
const test = require("node:test");

const Crop = require("../models/Crop");
const Reminder = require("../models/Reminder");
const protect = require("../middleware/authMiddleware");
const controller = require("../controllers/reminderController");

const userId = "650000000000000000000001";
const otherUserId = "650000000000000000000002";
const cropId = "650000000000000000000020";
const reminderId = "650000000000000000000030";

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
    const query = {
        sort() { return query; },
        skip() { return query; },
        limit() { return query; },
        select() { return query; },
        then(resolve, reject) {
            return Promise.resolve(result).then(resolve, reject);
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

const ownedCrop = { _id: cropId, userId };
const baseReminderInput = {
    activityType: "General",
    title: "Check field",
    description: "Walk the field",
    dueDate: "2026-12-10",
    priority: "Medium",
    isRecurring: false,
    recurrenceFrequency: "None",
};

const makeReminder = (overrides = {}) => ({
    _id: reminderId,
    userId,
    cropId: null,
    activityType: "General",
    title: "Check field",
    description: "",
    dueDate: new Date("2026-12-10T00:00:00.000Z"),
    dueTime: null,
    priority: "Medium",
    status: "Pending",
    isRecurring: false,
    recurrenceFrequency: "None",
    recurrenceInterval: null,
    recurrenceEndDate: null,
    nextOccurrence: null,
    completedAt: null,
    completionNotes: "",
    seriesId: null,
    occurrenceNumber: 1,
    nextOccurrenceId: null,
    occurrenceHistory: [],
    save: async function save() { return this; },
    ...overrides,
});

const cropQuery = (crop) => ({
    select() {
        return Promise.resolve(crop);
    },
    then(resolve, reject) {
        return Promise.resolve(crop).then(resolve, reject);
    },
});

test("validates recurrence constraints in the Reminder model", async () => {
    const valid = new Reminder({
        ...baseReminderInput,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        userId,
        isRecurring: true,
        recurrenceFrequency: "Custom",
        recurrenceInterval: 3,
    });
    await valid.validate();

    const invalidCustom = new Reminder({
        ...baseReminderInput,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        userId,
        isRecurring: true,
        recurrenceFrequency: "Custom",
        recurrenceInterval: 0,
    });
    await assert.rejects(invalidCustom.validate(), { name: "ValidationError" });

    const invalidOneTime = new Reminder({
        ...baseReminderInput,
        userId,
        isRecurring: false,
        recurrenceFrequency: "Daily",
    });
    await assert.rejects(invalidOneTime.validate(), { name: "ValidationError" });

    const intervalOnWeekly = new Reminder({
        ...baseReminderInput,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        userId,
        isRecurring: true,
        recurrenceFrequency: "Weekly",
        recurrenceInterval: 2,
    });
    await assert.rejects(intervalOnWeekly.validate(), { name: "ValidationError" });

    const monthlyWithoutAnchor = new Reminder({
        ...baseReminderInput,
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        userId,
        isRecurring: true,
        recurrenceFrequency: "Monthly",
    });
    await assert.rejects(monthlyWithoutAnchor.validate(), {
        name: "ValidationError",
    });
});

test("creates a one-time general reminder without a crop", async (t) => {
    replaceMethod(t, Reminder.prototype, "save", async function save() { return this; });

    const res = await runHandler(controller.createReminder, {
        body: { ...baseReminderInput, userId: otherUserId },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.reminder.userId.toString(), userId);
    assert.equal(res.body.reminder.cropId, null);
    assert.equal(res.body.reminder.isRecurring, false);
});

test("creates recurring activity reminder with owned crop and occurrence tracking", async (t) => {
    replaceMethod(t, Crop, "findOne", () => cropQuery(ownedCrop));
    replaceMethod(t, Reminder.prototype, "save", async function save() { return this; });

    const res = await runHandler(controller.createReminder, {
        body: {
            ...baseReminderInput,
            activityType: "Irrigation",
            cropId,
            isRecurring: true,
            recurrenceFrequency: "Weekly",
        },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.reminder.seriesId.toString(), res.body.reminder._id.toString());
    assert.equal(res.body.reminder.occurrenceNumber, 1);
    assert.equal(res.body.reminder.occurrenceHistory[0].event, "Scheduled");
});

test("date-only recurrence end dates include their entire UTC day", async (t) => {
    replaceMethod(t, Reminder.prototype, "save", async function save() { return this; });
    const dueDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    dueDate.setUTCHours(8, 30, 0, 0);
    const dateOnly = dueDate.toISOString().slice(0, 10);

    const res = await runHandler(controller.createReminder, {
        body: {
            ...baseReminderInput,
            dueDate: dueDate.toISOString(),
            isRecurring: true,
            recurrenceFrequency: "Daily",
            recurrenceEndDate: dateOnly,
        },
    });

    assert.equal(res.statusCode, 201);
    assert.equal(
        res.body.reminder.recurrenceEndDate.toISOString(),
        `${dateOnly}T23:59:59.999Z`
    );
});

test("rejects invalid custom recurrence, activity reminders without crop, and invalid dates", async () => {
    const noInterval = await runHandler(controller.createReminder, {
        body: {
            ...baseReminderInput,
            isRecurring: true,
            recurrenceFrequency: "Custom",
        },
    });
    const noCrop = await runHandler(controller.createReminder, {
        body: { ...baseReminderInput, activityType: "Fertilizer" },
    });
    const invalidDate = await runHandler(controller.createReminder, {
        body: { ...baseReminderInput, dueDate: "2026-02-31" },
    });
    const endBeforeDue = await runHandler(controller.createReminder, {
        body: {
            ...baseReminderInput,
            dueDate: "2099-01-02",
            isRecurring: true,
            recurrenceFrequency: "Daily",
            recurrenceEndDate: "2099-01-01",
        },
    });
    const pastEnd = await runHandler(controller.createReminder, {
        body: {
            ...baseReminderInput,
            dueDate: "2000-01-01",
            isRecurring: true,
            recurrenceFrequency: "Daily",
            recurrenceEndDate: "2000-01-02",
        },
    });
    assert.equal(noInterval.statusCode, 400);
    assert.equal(noCrop.statusCode, 400);
    assert.equal(invalidDate.statusCode, 400);
    assert.equal(endBeforeDue.statusCode, 400);
    assert.equal(pastEnd.statusCode, 400);
});

test("rejects a crop not owned by the authenticated user", async (t) => {
    replaceMethod(t, Crop, "findOne", () => cropQuery(null));
    const res = await runHandler(controller.createReminder, {
        body: {
            ...baseReminderInput,
            activityType: "Pesticide",
            cropId,
        },
    });
    assert.equal(res.statusCode, 404);
});

test("requires authentication at the route middleware boundary", async () => {
    let statusCode = 200;
    let nextCalled = false;
    const req = { headers: {} };
    const res = {
        status(status) {
            statusCode = status;
            return this;
        },
        json() {
            return this;
        },
    };
    await protect(req, res, () => { nextCalled = true; });
    assert.equal(statusCode, 401);
    assert.equal(nextCalled, false);
});

test("enforces reminder ownership for ID lookup", async (t) => {
    replaceMethod(t, Reminder, "findOne", async () => null);
    const res = await runHandler(controller.getReminderById, {
        params: { id: reminderId },
    });
    assert.equal(res.statusCode, 404);
});

test("updates and deletes an owned reminder", async (t) => {
    const reminder = makeReminder();
    replaceMethod(t, Reminder, "findOne", async () => reminder);
    replaceMethod(t, Reminder, "deleteOne", async () => ({ deletedCount: 1 }));

    const updated = await runHandler(controller.updateReminder, {
        params: { id: reminderId },
        body: { title: "Inspect north field" },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.body.reminder.title, "Inspect north field");

    const deleted = await runHandler(controller.deleteReminder, {
        params: { id: reminderId },
    });
    assert.equal(deleted.statusCode, 200);
});

test("editing recurrence settings appends history without replacing prior occurrences", async (t) => {
    const firstScheduled = {
        occurrenceNumber: 1,
        event: "Scheduled",
        dueDate: new Date("2026-12-10T00:00:00.000Z"),
        occurredAt: new Date("2026-12-01T00:00:00.000Z"),
    };
    const completed = {
        occurrenceNumber: 1,
        event: "Completed",
        dueDate: firstScheduled.dueDate,
        occurredAt: new Date("2026-12-10T00:00:00.000Z"),
    };
    const reminder = makeReminder({
        isRecurring: true,
        recurrenceFrequency: "Weekly",
        seriesId: reminderId,
        occurrenceHistory: [firstScheduled, completed],
    });
    replaceMethod(t, Reminder, "findOne", async () => reminder);
    replaceMethod(t, Reminder.prototype, "save", async function save() { return this; });

    const res = await runHandler(controller.updateReminder, {
        params: { id: reminderId },
        body: {
            isRecurring: true,
            recurrenceFrequency: "Custom",
            recurrenceInterval: 3,
        },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.reminder.occurrenceHistory[0], firstScheduled);
    assert.equal(res.body.reminder.occurrenceHistory[1], completed);
    assert.equal(
        res.body.reminder.occurrenceHistory[2].event,
        "RecurrenceUpdated"
    );
    assert.equal(res.body.reminder.recurrenceInterval, 3);
});

test("completes recurring reminders and generates one next occurrence", async (t) => {
    const reminder = makeReminder({
        activityType: "Irrigation",
        cropId,
        dueDate: new Date("2026-12-10T08:30:00.000Z"),
        dueTime: "08:30",
        isRecurring: true,
        recurrenceFrequency: "Daily",
        seriesId: reminderId,
        occurrenceNumber: 1,
        occurrenceHistory: [
            {
                occurrenceNumber: 1,
                event: "Scheduled",
                dueDate: new Date("2026-12-10T08:30:00.000Z"),
                occurredAt: new Date("2026-12-01T00:00:00.000Z"),
            },
        ],
    });
    const created = new Map();
    replaceMethod(t, Reminder, "findOne", async (filter) => {
        if (filter._id) {
            return String(filter._id) === String(reminder._id)
                ? reminder
                : [...created.values()].find(
                      (item) => String(item._id) === String(filter._id)
                  ) || null;
        }
        if (filter.seriesId) {
            return created.get(filter.occurrenceNumber) || null;
        }
        return null;
    });
    replaceMethod(t, Reminder, "findOneAndUpdate", async (filter, update) => {
        if (
            String(filter._id) !== String(reminder._id) ||
            !["Pending", "Overdue"].includes(reminder.status)
        ) {
            return null;
        }
        Object.assign(reminder, update.$set);
        reminder.occurrenceHistory.push(update.$push.occurrenceHistory);
        return reminder;
    });
    replaceMethod(t, Reminder.prototype, "save", async function save() {
        if (this.occurrenceNumber > 1) {
            created.set(this.occurrenceNumber, this);
        }
        return this;
    });

    const first = await runHandler(controller.completeReminder, {
        params: { id: reminderId },
        body: { completionNotes: "Watered" },
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.reminder.status, "Completed");
    assert.equal(first.body.nextOccurrence.occurrenceNumber, 2);
    assert.equal(
        first.body.nextOccurrence.dueDate.toISOString(),
        "2026-12-11T08:30:00.000Z"
    );
    assert.equal(reminder.occurrenceHistory.length, 2);

    const retry = await runHandler(controller.completeReminder, {
        params: { id: reminderId },
    });
    assert.equal(retry.statusCode, 200);
    assert.equal(created.size, 1);
});

test("concurrent completion requests atomically record history and create one occurrence", async (t) => {
    const parent = makeReminder({
        activityType: "Irrigation",
        cropId,
        dueDate: new Date("2026-12-10T08:30:00.000Z"),
        isRecurring: true,
        recurrenceFrequency: "Daily",
        seriesId: reminderId,
        occurrenceNumber: 1,
        occurrenceHistory: [
            {
                occurrenceNumber: 1,
                event: "Scheduled",
                dueDate: new Date("2026-12-10T08:30:00.000Z"),
                occurredAt: new Date("2026-12-01T00:00:00.000Z"),
            },
        ],
    });
    const childrenByOccurrence = new Map();
    const childrenById = new Map();
    let persistedStatus = "Pending";
    let completionEvents = 0;
    let saveAttempts = 0;

    replaceMethod(t, Reminder, "findOne", async (filter) => {
        if (filter.seriesId) {
            return childrenByOccurrence.get(filter.occurrenceNumber) || null;
        }
        if (String(filter._id) === String(parent._id)) {
            return { ...parent, status: persistedStatus };
        }
        return childrenById.get(String(filter._id)) || null;
    });
    replaceMethod(t, Reminder, "findOneAndUpdate", async (filter, update) => {
        if (persistedStatus !== "Pending") return null;
        persistedStatus = update.$set.status;
        Object.assign(parent, update.$set);
        parent.occurrenceHistory.push(update.$push.occurrenceHistory);
        completionEvents++;
        return parent;
    });
    replaceMethod(t, Reminder.prototype, "save", async function save() {
        if (this.occurrenceNumber > 1) {
            saveAttempts++;
            const key = String(this._id);
            if (childrenById.has(key)) {
                const duplicate = new Error("duplicate occurrence ID");
                duplicate.code = 11000;
                throw duplicate;
            }
            childrenById.set(key, this);
            childrenByOccurrence.set(this.occurrenceNumber, this);
        }
        return this;
    });

    const requests = await Promise.all([
        runHandler(controller.completeReminder, { params: { id: reminderId } }),
        runHandler(controller.completeReminder, { params: { id: reminderId } }),
    ]);

    assert.deepEqual(requests.map((response) => response.statusCode), [200, 200]);
    assert.equal(completionEvents, 1);
    assert.equal(
        parent.occurrenceHistory.filter((entry) => entry.event === "Completed").length,
        1
    );
    assert.equal(childrenByOccurrence.size, 1);
    assert.ok(saveAttempts >= 1);
});

test("does not generate a recurrence beyond its end date", async (t) => {
    const reminder = makeReminder({
        isRecurring: true,
        recurrenceFrequency: "Daily",
        recurrenceEndDate: new Date("2026-12-10T00:00:00.000Z"),
        seriesId: reminderId,
    });
    replaceMethod(t, Reminder, "findOne", async (filter) =>
        filter._id ? reminder : null
    );
    replaceMethod(t, Reminder, "findOneAndUpdate", async (filter, update) => {
        Object.assign(reminder, update.$set);
        reminder.occurrenceHistory.push(update.$push.occurrenceHistory);
        return reminder;
    });
    replaceMethod(t, Reminder.prototype, "save", async function save() { return this; });

    const res = await runHandler(controller.completeReminder, {
        params: { id: reminderId },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.nextOccurrence, null);
    assert.equal(reminder.nextOccurrence, null);
});

test("calculates weekly, custom-day, month-end and leap-year recurrence dates in UTC", async () => {
    const start = new Date("2026-12-10T08:30:00.000Z");
    assert.equal(
        controller.addCalendarInterval(start, "Weekly", 1).toISOString(),
        "2026-12-17T08:30:00.000Z"
    );
    assert.equal(
        controller.addCalendarInterval(start, "Custom", 3).toISOString(),
        "2026-12-13T08:30:00.000Z"
    );

    const january31 = new Date("2026-01-31T08:00:00.000Z");
    const february28 = controller.addCalendarInterval(
        january31,
        "Monthly",
        1,
        31
    );
    const march31 = controller.addCalendarInterval(
        february28,
        "Monthly",
        1,
        31
    );
    assert.equal(february28.toISOString(), "2026-02-28T08:00:00.000Z");
    assert.equal(march31.toISOString(), "2026-03-31T08:00:00.000Z");

    const leapFebruary = controller.addCalendarInterval(
        new Date("2024-01-31T08:00:00.000Z"),
        "Monthly",
        1,
        31
    );
    const leapMarch = controller.addCalendarInterval(
        leapFebruary,
        "Monthly",
        1,
        31
    );
    assert.equal(leapFebruary.toISOString(), "2024-02-29T08:00:00.000Z");
    assert.equal(leapMarch.toISOString(), "2024-03-31T08:00:00.000Z");
});

test("skips and cancels pending reminders", async (t) => {
    const skipped = makeReminder();
    const cancelled = makeReminder({ _id: "650000000000000000000031" });
    replaceMethod(t, Reminder, "findOne", async (filter) =>
        String(filter._id) === String(skipped._id) ? skipped : cancelled
    );
    replaceMethod(t, Reminder, "findOneAndUpdate", async (filter, update) => {
        const reminder =
            String(filter._id) === String(skipped._id) ? skipped : cancelled;
        if (!["Pending", "Overdue"].includes(reminder.status)) return null;
        Object.assign(reminder, update.$set);
        reminder.occurrenceHistory.push(update.$push.occurrenceHistory);
        return reminder;
    });

    const skipResponse = await runHandler(controller.skipReminder, {
        params: { id: reminderId },
        body: { notes: "Not needed" },
    });
    const cancelResponse = await runHandler(controller.cancelReminder, {
        params: { id: cancelled._id },
    });
    assert.equal(skipResponse.body.reminder.status, "Skipped");
    assert.equal(cancelResponse.body.reminder.status, "Cancelled");
    assert.equal(cancelled.nextOccurrence, null);
});

test("supports activity, priority, date, and pagination filters", async (t) => {
    let capturedFilter;
    replaceMethod(t, Reminder, "find", (filter) => {
        capturedFilter = filter;
        return makeQuery([]);
    });
    replaceMethod(t, Reminder, "countDocuments", async () => 0);

    const res = await runHandler(controller.getReminders, {
        query: {
            activityType: "General",
            priority: "High",
            status: "Pending",
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            page: "2",
            limit: "5",
        },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(capturedFilter.userId, userId);
    assert.equal(capturedFilter.activityType, "General");
    assert.equal(res.body.pagination.page, 2);
});

test("upcoming and overdue endpoints enforce their own date/status filters", async (t) => {
    const filters = [];
    replaceMethod(t, Reminder, "find", (filter) => {
        filters.push(filter);
        return makeQuery([]);
    });
    replaceMethod(t, Reminder, "countDocuments", async () => 0);

    const upcoming = await runHandler(controller.getUpcomingReminders);
    const overdue = await runHandler(controller.getOverdueReminders);
    assert.equal(upcoming.statusCode, 200);
    assert.equal(overdue.statusCode, 200);
    assert.deepEqual(filters[0].status, { $in: ["Pending", "Overdue"] });
    assert.ok(filters[0].dueDate.$gte instanceof Date);
    assert.deepEqual(filters[1].status, { $in: ["Pending", "Overdue"] });
    assert.ok(filters[1].dueDate.$lt instanceof Date);
});

test("returns summary and empty reminder results", async (t) => {
    replaceMethod(t, Reminder, "countDocuments", async () => 0);
    replaceMethod(t, Reminder, "find", () => makeQuery([]));

    const summary = await runHandler(controller.getReminderSummary);
    const list = await runHandler(controller.getReminders);
    assert.equal(summary.body.summary.total, 0);
    assert.deepEqual(list.body.reminders, []);
});

test("lists reminders for an owned crop and rejects another user's crop", async (t) => {
    replaceMethod(t, Crop, "findOne", () => cropQuery(ownedCrop));
    replaceMethod(t, Reminder, "find", (filter) => {
        assert.equal(String(filter.cropId), cropId);
        return makeQuery([]);
    });
    replaceMethod(t, Reminder, "countDocuments", async () => 0);

    const result = await runHandler(controller.getRemindersByCrop, {
        params: { cropId },
        query: {},
    });
    assert.equal(result.statusCode, 200);

    replaceMethod(t, Crop, "findOne", () => cropQuery(null));
    const denied = await runHandler(controller.getRemindersByCrop, {
        params: { cropId },
        query: {},
    });
    assert.equal(denied.statusCode, 404);
});
