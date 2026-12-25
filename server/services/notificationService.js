const crypto = require("crypto");
const Reminder = require("../models/Reminder");
const Notification = require("../models/Notification");

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_OVERDUE_THRESHOLD_MINUTES = 60;
const DATABASE_BATCH_SIZE = 500;
const WRITE_BATCH_SIZE = 50;

const reminderFields =
    "_id userId cropId title description activityType dueDate dueTime priority status occurrenceNumber";

const asId = (value) => String(value?._id || value || "");

const getScheduledAt = (reminder) => {
    const dueDate = new Date(reminder.dueDate);
    if (Number.isNaN(dueDate.getTime())) return null;

    if (
        reminder.dueTime &&
        dueDate.getUTCHours() === 0 &&
        dueDate.getUTCMinutes() === 0 &&
        dueDate.getUTCSeconds() === 0 &&
        dueDate.getUTCMilliseconds() === 0
    ) {
        const [hours, minutes] = reminder.dueTime.split(":").map(Number);
        if (
            !Number.isInteger(hours) ||
            !Number.isInteger(minutes) ||
            hours < 0 ||
            hours > 23 ||
            minutes < 0 ||
            minutes > 59
        ) {
            return null;
        }
        dueDate.setUTCHours(hours, minutes, 0, 0);
    }

    return dueDate;
};

const getScheduleSignature = (reminder, scheduledAt, occurrenceNumber) =>
    crypto
        .createHash("sha256")
        .update(
            [
                asId(reminder._id),
                occurrenceNumber,
                scheduledAt.toISOString(),
                reminder.title || "",
                reminder.description || "",
                reminder.activityType || "",
                asId(reminder.cropId),
                reminder.priority || "",
            ].join("|")
        )
        .digest("hex");

const getDesiredAlert = (
    reminder,
    now,
    overdueThresholdMinutes = DEFAULT_OVERDUE_THRESHOLD_MINUTES
) => {
    if (!["Pending", "Overdue"].includes(reminder.status)) return null;
    const scheduledAt = getScheduledAt(reminder);
    if (!scheduledAt) return null;

    const difference = scheduledAt.getTime() - now.getTime();
    const overdueThresholdMs = overdueThresholdMinutes * 60 * 1000;
    let type;
    let message;
    let notificationScheduledFor;

    if (difference > 0 && difference <= DAY_MS) {
        type = "reminder_upcoming";
        message = `${reminder.title} is scheduled within the next 24 hours.`;
        notificationScheduledFor = new Date(scheduledAt.getTime() - DAY_MS);
    } else if (
        difference <= 0 &&
        difference >= -overdueThresholdMs
    ) {
        type = "reminder_due";
        message = `${reminder.title} is due now.`;
        notificationScheduledFor = scheduledAt;
    } else if (difference < -overdueThresholdMs) {
        type = "reminder_overdue";
        message = `${reminder.title} has been overdue for more than ${overdueThresholdMinutes} minutes.`;
        notificationScheduledFor = new Date(
            scheduledAt.getTime() + overdueThresholdMs
        );
    } else {
        return null;
    }

    const occurrenceNumber = reminder.occurrenceNumber || 1;
    const scheduleSignature = getScheduleSignature(
        reminder,
        scheduledAt,
        occurrenceNumber
    );

    return {
        reminderId: reminder._id,
        cropId: reminder.cropId || null,
        occurrenceNumber,
        type,
        title: reminder.title,
        message,
        priority: reminder.priority || "Medium",
        scheduledFor: notificationScheduledFor,
        scheduleSignature,
        deduplicationKey: `reminder:${asId(reminder._id)}:${occurrenceNumber}:${scheduleSignature}:${type}`,
    };
};

const isDuplicateKeyError = (error) => error?.code === 11000;

const findInBoundedPages = async (model, filter, fields) => {
    const records = [];
    let lastId = null;
    while (true) {
        const pageFilter = lastId
            ? { ...filter, _id: { $gt: lastId } }
            : filter;
        const batch = await model
            .find(pageFilter)
            .select(fields)
            .sort({ _id: 1 })
            .limit(DATABASE_BATCH_SIZE);
        records.push(...batch);
        if (batch.length < DATABASE_BATCH_SIZE) return records;

        const nextId = batch[batch.length - 1]._id;
        if (asId(nextId) === asId(lastId)) {
            throw new Error(
                "Notification synchronization pagination did not advance"
            );
        }
        lastId = nextId;
    }
};

const activeAlertIdentity = (reminderId, alert) =>
    [
        reminderId,
        alert.type,
        alert.scheduleSignature,
        alert.occurrenceNumber,
    ].join("|");

const syncReminderNotifications = async (
    userId,
    {
        now = new Date(),
        overdueThresholdMinutes = DEFAULT_OVERDUE_THRESHOLD_MINUTES,
    } = {}
) => {
    const currentTime = new Date(now);
    if (Number.isNaN(currentTime.getTime())) {
        throw new TypeError("A valid synchronization time is required");
    }
    if (
        !Number.isInteger(overdueThresholdMinutes) ||
        overdueThresholdMinutes < 0
    ) {
        throw new TypeError("overdueThresholdMinutes must be a non-negative integer");
    }

    const activeStatuses = ["Pending", "Overdue"];
    const candidateReminders = await findInBoundedPages(
        Reminder,
        {
            userId,
            status: { $in: activeStatuses },
            dueDate: { $lte: new Date(currentTime.getTime() + DAY_MS) },
        },
        reminderFields
    );
    const activeNotifications = await findInBoundedPages(
        Notification,
        {
            userId,
            reminderId: { $ne: null },
            archivedAt: null,
            deletedAt: null,
        },
        "_id reminderId occurrenceNumber type scheduleSignature"
    );

    const remindersById = new Map(
        candidateReminders.map((reminder) => [asId(reminder._id), reminder])
    );
    const activeReminderIds = [
        ...new Set(
            activeNotifications
                .map((notification) => asId(notification.reminderId))
                .filter(Boolean)
        ),
    ];
    for (
        let index = 0;
        index < activeReminderIds.length;
        index += DATABASE_BATCH_SIZE
    ) {
        const reminderBatch = await Reminder.find({
            userId,
            _id: {
                $in: activeReminderIds.slice(
                    index,
                    index + DATABASE_BATCH_SIZE
                ),
            },
        })
            .select(reminderFields)
            .limit(DATABASE_BATCH_SIZE);
        for (const reminder of reminderBatch) {
            remindersById.set(asId(reminder._id), reminder);
        }
    }

    const desiredByReminder = new Map();
    for (const reminder of remindersById.values()) {
        const desired = getDesiredAlert(
            reminder,
            currentTime,
            overdueThresholdMinutes
        );
        if (desired) desiredByReminder.set(asId(reminder._id), desired);
    }

    const staleNotificationIds = activeNotifications
        .filter((notification) => {
            const reminderId = asId(notification.reminderId);
            const desired = desiredByReminder.get(reminderId);
            return (
                !desired ||
                notification.type !== desired.type ||
                notification.scheduleSignature !== desired.scheduleSignature ||
                (notification.occurrenceNumber || 1) !== desired.occurrenceNumber
            );
        })
        .map((notification) => notification._id);

    if (staleNotificationIds.length) {
        await Notification.updateMany(
            { _id: { $in: staleNotificationIds }, userId, deletedAt: null },
            { $set: { archivedAt: currentTime } }
        );
    }

    const notificationsToCreate = [];
    const activeIdentities = new Set(
        activeNotifications.map((notification) =>
            activeAlertIdentity(asId(notification.reminderId), notification)
        )
    );
    for (const [reminderId, desired] of desiredByReminder) {
        if (activeIdentities.has(activeAlertIdentity(reminderId, desired))) {
            continue;
        }

        notificationsToCreate.push({
            userId,
            ...desired,
        });
    }

    let generatedCount = 0;
    for (
        let index = 0;
        index < notificationsToCreate.length;
        index += WRITE_BATCH_SIZE
    ) {
        const batch = notificationsToCreate.slice(
            index,
            index + WRITE_BATCH_SIZE
        );
        const results = await Promise.all(
            batch.map(async (notification) => {
                try {
                    return await Notification.updateOne(
                        {
                            userId,
                            deduplicationKey: notification.deduplicationKey,
                        },
                        { $setOnInsert: notification },
                        { upsert: true }
                    );
                } catch (error) {
                    if (isDuplicateKeyError(error)) return null;
                    throw error;
                }
            })
        );
        generatedCount += results.filter(
            (result) => result && (result.upsertedCount || result.upsertedId)
        ).length;
    }

    const unreadCount = await Notification.countDocuments({
        userId,
        isRead: false,
        archivedAt: null,
        deletedAt: null,
    });

    return {
        generatedCount,
        scannedCount: candidateReminders.length,
        unreadCount,
    };
};

module.exports = {
    DEFAULT_OVERDUE_THRESHOLD_MINUTES,
    getDesiredAlert,
    getScheduledAt,
    syncReminderNotifications,
};
