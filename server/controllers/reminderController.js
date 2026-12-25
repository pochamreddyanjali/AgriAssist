const mongoose = require("mongoose");
const crypto = require("crypto");
const Reminder = require("../models/Reminder");
const Crop = require("../models/Crop");
const {
    ACTIVITY_TYPES,
    PRIORITIES,
    STATUSES,
    RECURRENCE_FREQUENCIES,
} = require("../models/Reminder");
const {
    isValidObjectId,
    parsePagination,
    parseValidDate,
    escapeRegex,
    buildDateRangeFilter,
} = require("../utils/financeValidation");

const hasOwn = (object, key) =>
    Object.prototype.hasOwnProperty.call(object, key);

const MAX_TEXT_LENGTHS = {
    title: 160,
    description: 2000,
    completionNotes: 1000,
    notes: 1000,
};

const validateText = (value, field, required = false) => {
    if (typeof value !== "string") {
        return required ? `${field} is required` : `${field} must be text`;
    }
    if (required && !value.trim()) return `${field} is required`;
    if (value.trim().length > MAX_TEXT_LENGTHS[field]) {
        return `${field} must be ${MAX_TEXT_LENGTHS[field]} characters or fewer`;
    }
    return null;
};

const findOwnedCrop = async (cropId, userId) => {
    if (cropId === undefined || cropId === null || cropId === "") {
        return { crop: null };
    }
    if (!isValidObjectId(String(cropId))) {
        return { error: { status: 400, message: "Invalid cropId" } };
    }
    const crop = await Crop.findOne({ _id: cropId, userId }).select("_id");
    if (!crop) {
        return { error: { status: 404, message: "Crop not found" } };
    }
    return { crop };
};

const normalizeReminderInput = (body, existing = null) => {
    const input = {
        activityType:
            body.activityType === undefined
                ? existing?.activityType
                : body.activityType,
        title: body.title === undefined ? existing?.title : body.title,
        description:
            body.description === undefined
                ? existing?.description || ""
                : body.description,
        dueDate: body.dueDate === undefined ? existing?.dueDate : body.dueDate,
        dueTime: body.dueTime === undefined ? existing?.dueTime : body.dueTime,
        priority:
            body.priority === undefined ? existing?.priority || "Medium" : body.priority,
        isRecurring:
            body.isRecurring === undefined
                ? existing?.isRecurring || false
                : body.isRecurring,
        recurrenceFrequency:
            body.recurrenceFrequency === undefined
                ? existing?.recurrenceFrequency || "None"
                : body.recurrenceFrequency,
        recurrenceInterval:
            body.recurrenceInterval === undefined
                ? existing?.recurrenceInterval
                : body.recurrenceInterval,
        recurrenceEndDate:
            body.recurrenceEndDate === undefined
                ? existing?.recurrenceEndDate
                : body.recurrenceEndDate,
    };

    if (!ACTIVITY_TYPES.includes(input.activityType)) {
        return { error: "Invalid activityType" };
    }
    for (const field of ["title", "description"]) {
        const error = validateText(
            input[field],
            field,
            field === "title"
        );
        if (error) return { error };
        input[field] = input[field].trim();
    }

    const dueDate = parseValidDate(input.dueDate);
    if (!dueDate) return { error: "Valid dueDate is required" };
    input.dueDate = dueDate;

    if (input.dueTime === "") input.dueTime = null;
    if (
        input.dueTime !== undefined &&
        input.dueTime !== null &&
        (typeof input.dueTime !== "string" ||
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.dueTime))
    ) {
        return { error: "dueTime must use HH:mm 24-hour format" };
    }

    if (!PRIORITIES.includes(input.priority)) {
        return { error: "Invalid priority" };
    }
    if (typeof input.isRecurring !== "boolean") {
        return { error: "isRecurring must be a boolean" };
    }
    if (
        input.isRecurring === false &&
        body.isRecurring === false &&
        body.recurrenceFrequency === undefined
    ) {
        input.recurrenceFrequency = "None";
    }
    if (!RECURRENCE_FREQUENCIES.includes(input.recurrenceFrequency)) {
        return { error: "Invalid recurrenceFrequency" };
    }

    if (input.isRecurring) {
        if (input.recurrenceFrequency === "None") {
            return { error: "Recurring reminders need a recurrence frequency" };
        }
        if (input.recurrenceFrequency === "Custom") {
            const interval = Number(input.recurrenceInterval);
            if (!Number.isInteger(interval) || interval <= 0) {
                return {
                    error: "Custom recurrence requires a positive integer recurrenceInterval (in days)",
                };
            }
            input.recurrenceInterval = interval;
        } else {
            input.recurrenceInterval = null;
        }
    } else {
        if (input.recurrenceFrequency !== "None") {
            return {
                error: "Non-recurring reminders must use recurrenceFrequency None",
            };
        }
        if (
            input.recurrenceInterval !== undefined &&
            input.recurrenceInterval !== null &&
            input.recurrenceInterval !== ""
        ) {
            return {
                error: "Non-recurring reminders cannot have a recurrenceInterval",
            };
        }
        input.recurrenceInterval = null;
        input.recurrenceEndDate = null;
    }

    if (input.recurrenceEndDate === "" || input.recurrenceEndDate === null) {
        input.recurrenceEndDate = null;
    } else if (input.recurrenceEndDate !== undefined) {
        input.recurrenceEndDate = parseValidDate(input.recurrenceEndDate, {
            endOfDayIfDateOnly: true,
        });
        if (!input.recurrenceEndDate) {
            return { error: "Invalid recurrenceEndDate" };
        }
        if (input.recurrenceEndDate < input.dueDate) {
            return { error: "recurrenceEndDate cannot be before dueDate" };
        }
        if (input.recurrenceEndDate < new Date()) {
            return { error: "recurrenceEndDate cannot be in the past" };
        }
    }

    return { value: input };
};

const validateCropForType = async (cropId, activityType, userId) => {
    const result = await findOwnedCrop(cropId, userId);
    if (result.error) return result;
    if (activityType !== "General" && !result.crop) {
        return {
            error: {
                status: 400,
                message: "Activity-specific reminders must be linked to a crop",
            },
        };
    }
    return result;
};

const findOwnedReminder = async (id, userId) => {
    if (!isValidObjectId(id)) {
        return { error: { status: 400, message: "Invalid reminder ID" } };
    }
    const reminder = await Reminder.findOne({ _id: id, userId });
    if (!reminder) {
        return { error: { status: 404, message: "Reminder not found" } };
    }
    return { reminder };
};

const createReminder = async (req, res) => {
    try {
        const body = req.body || {};
        const normalized = normalizeReminderInput(body);
        if (normalized.error) {
            return res.status(400).json({ success: false, message: normalized.error });
        }
        const cropId = hasOwn(body, "cropId") ? body.cropId : null;
        const cropResult = await validateCropForType(
            cropId,
            normalized.value.activityType,
            req.user._id
        );
        if (cropResult.error) {
            return res.status(cropResult.error.status).json({
                success: false,
                message: cropResult.error.message,
            });
        }

        const reminderId = new mongoose.Types.ObjectId();
        const reminder = new Reminder({
            ...normalized.value,
            _id: reminderId,
            userId: req.user._id,
            cropId: cropResult.crop?._id || null,
            status: "Pending",
            seriesId: normalized.value.isRecurring ? reminderId : null,
            occurrenceNumber: 1,
            recurrenceAnchorDay:
                normalized.value.isRecurring &&
                normalized.value.recurrenceFrequency === "Monthly"
                    ? normalized.value.dueDate.getUTCDate()
                    : null,
            nextOccurrence: normalized.value.isRecurring
                ? normalized.value.dueDate
                : null,
            occurrenceHistory: [
                {
                    occurrenceNumber: 1,
                    event: "Scheduled",
                    dueDate: normalized.value.dueDate,
                    occurredAt: new Date(),
                },
            ],
        });
        await reminder.save();
        return res.status(201).json({
            success: true,
            message: "Reminder created successfully",
            reminder,
        });
    } catch (error) {
        if (error.name === "ValidationError" || error.name === "CastError") {
            return res.status(400).json({ success: false, message: error.message });
        }
        console.error("Create Reminder Error:", error);
        return res.status(500).json({ success: false, message: "Failed to create reminder" });
    }
};

const buildReminderFilter = async (req, forcedFilter = {}) => {
    const filter = { userId: req.user._id };
    const { cropId, activityType, status, priority, search } = req.query;

    if (cropId) {
        if (!isValidObjectId(String(cropId))) {
            return { error: "Invalid cropId filter" };
        }
        const crop = await Crop.findOne({
            _id: String(cropId),
            userId: req.user._id,
        }).select("_id");
        if (!crop) return { error: "Crop not found" };
        if (
            forcedFilter.cropId &&
            String(forcedFilter.cropId) !== String(crop._id)
        ) {
            return { error: "Crop filter does not match route cropId" };
        }
        filter.cropId = crop._id;
    }
    if (activityType) {
        if (!ACTIVITY_TYPES.includes(String(activityType))) {
            return { error: "Invalid activityType filter" };
        }
        filter.activityType = String(activityType);
    }
    if (status) {
        if (!STATUSES.includes(String(status))) {
            return { error: "Invalid status filter" };
        }
        filter.status = String(status);
    }
    if (priority) {
        if (!PRIORITIES.includes(String(priority))) {
            return { error: "Invalid priority filter" };
        }
        filter.priority = String(priority);
    }
    const dateRange = buildDateRangeFilter(
        req.query.startDate,
        req.query.endDate
    );
    if (dateRange.error) return { error: dateRange.error };
    if (dateRange.range) filter.dueDate = dateRange.range;
    if (search && String(search).trim()) {
        const regex = escapeRegex(String(search).trim());
        filter.$or = [
            { title: { $regex: regex, $options: "i" } },
            { description: { $regex: regex, $options: "i" } },
        ];
    }

    for (const [key, value] of Object.entries(forcedFilter)) {
        if (key === "dueDate" && filter.dueDate) {
            const userRange = filter.dueDate;
            const requiredRange = value;
            const lowerBounds = [userRange.$gte, requiredRange.$gte].filter(Boolean);
            const upperBounds = [userRange.$lte, requiredRange.$lte, requiredRange.$lt].filter(Boolean);
            const lowerBound =
                lowerBounds.length > 0
                    ? new Date(Math.max(...lowerBounds.map(Number)))
                    : null;
            const upperBound =
                upperBounds.length > 0
                    ? new Date(Math.min(...upperBounds.map(Number)))
                    : null;
            if (
                lowerBound &&
                upperBound &&
                lowerBound > upperBound
            ) {
                filter.dueDate = { $in: [] };
            } else {
                filter.dueDate = { ...userRange, ...requiredRange };
                if (
                    lowerBound &&
                    (!filter.dueDate.$gte ||
                        lowerBound > filter.dueDate.$gte)
                ) {
                    filter.dueDate.$gte = lowerBound;
                }
                if (
                    upperBound &&
                    (!filter.dueDate.$lte ||
                        upperBound < filter.dueDate.$lte)
                ) {
                    filter.dueDate.$lte = upperBound;
                }
            }
        } else {
            filter[key] = value;
        }
    }
    return { filter };
};

const listReminders = async (req, res, forcedFilter = {}) => {
    try {
        const built = await buildReminderFilter(req, forcedFilter);
        if (built.error) {
            const status = built.error === "Crop not found" ? 404 : 400;
            return res.status(status).json({ success: false, message: built.error });
        }
        const { page, limit, skip } = parsePagination(req.query);
        const order = req.query.sortOrder === "asc" ? 1 : -1;
        const [reminders, total] = await Promise.all([
            Reminder.find(built.filter)
                .sort({ dueDate: order, createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Reminder.countDocuments(built.filter),
        ]);
        return res.status(200).json({
            success: true,
            reminders,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit) || 1,
            },
        });
    } catch (error) {
        console.error("List Reminders Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch reminders" });
    }
};

const getReminders = (req, res) => listReminders(req, res);

const getUpcomingReminders = (req, res) =>
    listReminders(req, res, {
        status: { $in: ["Pending", "Overdue"] },
        dueDate: { $gte: new Date() },
    });

const getOverdueReminders = (req, res) =>
    listReminders(req, res, {
        status: { $in: ["Pending", "Overdue"] },
        dueDate: { $lt: new Date() },
    });

const getRemindersByCrop = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.cropId)) {
            return res.status(400).json({ success: false, message: "Invalid cropId" });
        }
        const crop = await Crop.findOne({
            _id: req.params.cropId,
            userId: req.user._id,
        }).select("_id");
        if (!crop) {
            return res.status(404).json({ success: false, message: "Crop not found" });
        }
        return listReminders(req, res, { cropId: crop._id });
    } catch (error) {
        console.error("Crop Reminders Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch crop reminders" });
    }
};

const getReminderSummary = async (req, res) => {
    try {
        const userId = req.user._id;
        const now = new Date();
        const [total, pending, completed, skipped, cancelled, overdue, highPriority] =
            await Promise.all([
                Reminder.countDocuments({ userId }),
                Reminder.countDocuments({ userId, status: "Pending" }),
                Reminder.countDocuments({ userId, status: "Completed" }),
                Reminder.countDocuments({ userId, status: "Skipped" }),
                Reminder.countDocuments({ userId, status: "Cancelled" }),
                Reminder.countDocuments({
                    userId,
                    status: { $in: ["Pending", "Overdue"] },
                    dueDate: { $lt: now },
                }),
                Reminder.countDocuments({ userId, priority: "High", status: "Pending" }),
            ]);
        return res.status(200).json({
            success: true,
            summary: {
                total,
                pending,
                completed,
                skipped,
                cancelled,
                overdue,
                highPriority,
            },
        });
    } catch (error) {
        console.error("Reminder Summary Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch reminder summary" });
    }
};

const getReminderById = async (req, res) => {
    try {
        const result = await findOwnedReminder(req.params.id, req.user._id);
        if (result.error) {
            return res.status(result.error.status).json({
                success: false,
                message: result.error.message,
            });
        }
        const nextOccurrence = result.reminder.nextOccurrenceId
            ? await Reminder.findOne({
                  _id: result.reminder.nextOccurrenceId,
                  userId: req.user._id,
              })
            : null;
        return res.status(200).json({
            success: true,
            reminder: result.reminder,
            nextOccurrence,
        });
    } catch (error) {
        console.error("Get Reminder Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch reminder" });
    }
};

const updateReminder = async (req, res) => {
    try {
        const result = await findOwnedReminder(req.params.id, req.user._id);
        if (result.error) {
            return res.status(result.error.status).json({
                success: false,
                message: result.error.message,
            });
        }
        const reminder = result.reminder;
        if (!["Pending", "Overdue"].includes(reminder.status)) {
            return res.status(409).json({
                success: false,
                message: "Only pending reminders can be edited",
            });
        }

        const body = req.body || {};
        const normalized = normalizeReminderInput(body, reminder);
        if (normalized.error) {
            return res.status(400).json({ success: false, message: normalized.error });
        }
        const cropId = hasOwn(body, "cropId")
            ? body.cropId
            : reminder.cropId?.toString() || null;
        const cropResult = await validateCropForType(
            cropId,
            normalized.value.activityType,
            req.user._id
        );
        if (cropResult.error) {
            return res.status(cropResult.error.status).json({
                success: false,
                message: cropResult.error.message,
            });
        }

        const dueDateChanged =
            new Date(reminder.dueDate).getTime() !==
                normalized.value.dueDate.getTime() ||
            reminder.dueTime !== normalized.value.dueTime;
        const recurrenceSettingsChanged =
            reminder.isRecurring !== normalized.value.isRecurring ||
            reminder.recurrenceFrequency !==
                normalized.value.recurrenceFrequency ||
            reminder.recurrenceInterval !==
                normalized.value.recurrenceInterval ||
            new Date(reminder.recurrenceEndDate || 0).getTime() !==
                new Date(normalized.value.recurrenceEndDate || 0).getTime();
        const recurrenceAnchorDay =
            normalized.value.isRecurring &&
            normalized.value.recurrenceFrequency === "Monthly"
                ? reminder.isRecurring &&
                  reminder.recurrenceFrequency === "Monthly" &&
                  !dueDateChanged
                    ? reminder.recurrenceAnchorDay ||
                      reminder.dueDate.getUTCDate()
                    : normalized.value.dueDate.getUTCDate()
                : null;
        Object.assign(reminder, normalized.value, {
            cropId: cropResult.crop?._id || null,
            nextOccurrence: normalized.value.isRecurring
                ? normalized.value.dueDate
                : null,
            recurrenceAnchorDay,
        });
        if (dueDateChanged) {
            reminder.occurrenceHistory.push({
                occurrenceNumber: reminder.occurrenceNumber,
                event: "Rescheduled",
                dueDate: normalized.value.dueDate,
                occurredAt: new Date(),
                notes: "Reminder due date changed",
            });
        }
        if (recurrenceSettingsChanged) {
            reminder.occurrenceHistory.push({
                occurrenceNumber: reminder.occurrenceNumber,
                event: "RecurrenceUpdated",
                dueDate: normalized.value.dueDate,
                occurredAt: new Date(),
                notes: "Recurrence settings changed",
            });
        }
        await reminder.save();
        if (
            dueDateChanged &&
            reminder.previousOccurrenceId
        ) {
            const previous = await Reminder.findOne({
                _id: reminder.previousOccurrenceId,
                userId: req.user._id,
            });
            if (previous) {
                previous.nextOccurrence = reminder.dueDate;
                await previous.save();
            }
        }
        return res.status(200).json({
            success: true,
            message: "Reminder updated successfully",
            reminder,
        });
    } catch (error) {
        if (error.name === "ValidationError" || error.name === "CastError") {
            return res.status(400).json({ success: false, message: error.message });
        }
        console.error("Update Reminder Error:", error);
        return res.status(500).json({ success: false, message: "Failed to update reminder" });
    }
};

const addCalendarInterval = (date, frequency, interval, anchorDay) => {
    const next = new Date(date);
    if (frequency === "Daily") {
        next.setUTCDate(next.getUTCDate() + 1);
    } else if (frequency === "Weekly") {
        next.setUTCDate(next.getUTCDate() + 7);
    } else if (frequency === "Monthly") {
        const dayOfMonth = anchorDay || next.getUTCDate();
        next.setUTCDate(1);
        next.setUTCMonth(next.getUTCMonth() + 1);
        const lastDay = new Date(
            Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)
        ).getUTCDate();
        next.setUTCDate(Math.min(dayOfMonth, lastDay));
    } else if (frequency === "Custom") {
        next.setUTCDate(next.getUTCDate() + interval);
    }
    return next;
};

const nextDueDateFor = (reminder) => {
    const firstScheduledOccurrence = (reminder.occurrenceHistory || []).find(
        (entry) =>
            entry.occurrenceNumber === 1 && entry.event === "Scheduled"
    );
    const recurrenceAnchorDay =
        reminder.recurrenceAnchorDay ||
        (firstScheduledOccurrence
            ? new Date(firstScheduledOccurrence.dueDate).getUTCDate()
            : reminder.dueDate.getUTCDate());
    const nextDate = addCalendarInterval(
        reminder.dueDate,
        reminder.recurrenceFrequency,
        reminder.recurrenceFrequency === "Monthly"
            ? 1
            : reminder.recurrenceInterval || 1,
        recurrenceAnchorDay
    );
    if (reminder.dueTime) {
        // dueTime is interpreted in UTC, matching the API's UTC date handling.
        const [hours, minutes] = reminder.dueTime.split(":").map(Number);
        nextDate.setUTCHours(hours, minutes, 0, 0);
    }
    return nextDate;
};

const occurrenceIdFor = (seriesId, occurrenceNumber) => {
    const bytes = crypto
        .createHash("sha256")
        .update(`${seriesId}:${occurrenceNumber}`)
        .digest()
        .subarray(0, 12);
    return new mongoose.Types.ObjectId(bytes);
};

const ensureNextOccurrence = async (reminder) => {
    if (
        !reminder.isRecurring ||
        reminder.status !== "Completed" ||
        reminder.recurrenceFrequency === "None"
    ) {
        return null;
    }

    const occurrenceNumber = reminder.occurrenceNumber + 1;
    let nextDueDate = nextDueDateFor(reminder);
    if (
        reminder.recurrenceEndDate &&
        nextDueDate > reminder.recurrenceEndDate
    ) {
        reminder.nextOccurrence = null;
        await reminder.save();
        return null;
    }

    if (reminder.nextOccurrenceId) {
        const linkedOccurrence = await Reminder.findOne({
            _id: reminder.nextOccurrenceId,
            userId: reminder.userId,
        });
        if (linkedOccurrence) return linkedOccurrence;
    }

    const seriesId = reminder.seriesId || reminder._id;
    let nextReminder = await Reminder.findOne({ seriesId, occurrenceNumber });
    if (nextReminder) {
        reminder.nextOccurrenceId = nextReminder._id;
        reminder.nextOccurrence = nextReminder.dueDate;
        await reminder.save();
        return nextReminder;
    }

    const nextId = occurrenceIdFor(seriesId, occurrenceNumber);
    nextReminder = await Reminder.findOne({
        _id: nextId,
        userId: reminder.userId,
    });
    if (nextReminder) {
        reminder.nextOccurrenceId = nextReminder._id;
        reminder.nextOccurrence = nextReminder.dueDate;
        await reminder.save();
        return nextReminder;
    }

    nextReminder = new Reminder({
        userId: reminder.userId,
        cropId: reminder.cropId,
        activityType: reminder.activityType,
        title: reminder.title,
        description: reminder.description,
        dueDate: nextDueDate,
        dueTime: reminder.dueTime,
        priority: reminder.priority,
        status: "Pending",
        isRecurring: true,
        recurrenceFrequency: reminder.recurrenceFrequency,
        recurrenceInterval: reminder.recurrenceInterval,
        recurrenceAnchorDay:
            reminder.recurrenceFrequency === "Monthly"
                ? reminder.recurrenceAnchorDay ||
                  (reminder.occurrenceHistory || []).find(
                      (entry) =>
                          entry.occurrenceNumber === 1 &&
                          entry.event === "Scheduled"
                  )?.dueDate?.getUTCDate?.() ||
                  reminder.dueDate.getUTCDate()
                : null,
        recurrenceEndDate: reminder.recurrenceEndDate,
        nextOccurrence: nextDueDate,
        seriesId,
        occurrenceNumber,
        previousOccurrenceId: reminder._id,
        occurrenceHistory: [
            ...(reminder.occurrenceHistory || []),
            {
                occurrenceNumber,
                event: "Scheduled",
                dueDate: nextDueDate,
                occurredAt: new Date(),
            },
        ],
        _id: nextId,
    });

    try {
        await nextReminder.save();
    } catch (error) {
        if (error.code !== 11000) throw error;
        nextReminder = await Reminder.findOne({
            _id: nextId,
            userId: reminder.userId,
        });
        if (!nextReminder) {
            nextReminder = await Reminder.findOne({ seriesId, occurrenceNumber });
        }
        if (!nextReminder) throw error;
    }

    reminder.nextOccurrenceId = nextReminder._id;
    reminder.nextOccurrence = nextReminder.dueDate;
    await reminder.save();
    return nextReminder;
};

const completeReminder = async (req, res) => {
    try {
        const result = await findOwnedReminder(req.params.id, req.user._id);
        if (result.error) {
            return res.status(result.error.status).json({
                success: false,
                message: result.error.message,
            });
        }
        const reminder = result.reminder;
        if (reminder.status === "Cancelled" || reminder.status === "Skipped") {
            return res.status(409).json({
                success: false,
                message: "Cancelled or skipped reminders cannot be completed",
            });
        }
        const completionNotes = req.body?.completionNotes;
        if (completionNotes !== undefined) {
            const textError = validateText(completionNotes, "completionNotes");
            if (textError) {
                return res.status(400).json({
                    success: false,
                    message: textError,
                });
            }
        }

        let completedReminder = reminder;
        if (reminder.status !== "Completed") {
            const completedAt = new Date();
            const update = {
                $set: {
                    status: "Completed",
                    completedAt,
                    ...(completionNotes === undefined
                        ? {}
                        : { completionNotes: completionNotes.trim() }),
                },
                $push: {
                    occurrenceHistory: {
                        occurrenceNumber: reminder.occurrenceNumber,
                        event: "Completed",
                        dueDate: reminder.dueDate,
                        occurredAt: completedAt,
                        notes:
                            completionNotes === undefined
                                ? reminder.completionNotes || ""
                                : completionNotes.trim(),
                    },
                },
            };
            completedReminder = await Reminder.findOneAndUpdate(
                {
                    _id: reminder._id,
                    userId: req.user._id,
                    status: { $in: ["Pending", "Overdue"] },
                },
                update,
                { returnDocument: "after", runValidators: true }
            );
            if (!completedReminder) {
                completedReminder = await Reminder.findOne({
                    _id: reminder._id,
                    userId: req.user._id,
                });
                if (!completedReminder) {
                    return res.status(404).json({
                        success: false,
                        message: "Reminder not found",
                    });
                }
                if (completedReminder.status !== "Completed") {
                    return res.status(409).json({
                        success: false,
                        message: "Reminder status changed before completion",
                    });
                }
            }
        }

        const nextOccurrence = await ensureNextOccurrence(completedReminder);
        return res.status(200).json({
            success: true,
            message: "Reminder completed",
            reminder: completedReminder,
            nextOccurrence,
        });
    } catch (error) {
        console.error("Complete Reminder Error:", error);
        return res.status(500).json({ success: false, message: "Failed to complete reminder" });
    }
};

const updateTerminalStatus = (status) => async (req, res) => {
    try {
        const result = await findOwnedReminder(req.params.id, req.user._id);
        if (result.error) {
            return res.status(result.error.status).json({
                success: false,
                message: result.error.message,
            });
        }
        const existingReminder = result.reminder;
        if (!["Pending", "Overdue"].includes(existingReminder.status)) {
            return res.status(409).json({
                success: false,
                message: "Only pending reminders can change status",
            });
        }
        if (req.body?.notes !== undefined) {
            const textError = validateText(req.body.notes, "notes");
            if (textError) {
                return res.status(400).json({
                    success: false,
                    message: textError,
                });
            }
        }
        const reminder = await Reminder.findOneAndUpdate(
            {
                _id: existingReminder._id,
                userId: req.user._id,
                status: { $in: ["Pending", "Overdue"] },
            },
            {
                $set: { status, nextOccurrence: null },
                $push: {
                    occurrenceHistory: {
                        occurrenceNumber: existingReminder.occurrenceNumber,
                        event: status,
                        dueDate: existingReminder.dueDate,
                        occurredAt: new Date(),
                        notes:
                            typeof req.body?.notes === "string"
                                ? req.body.notes.trim().slice(0, 1000)
                                : "",
                    },
                },
            },
            { returnDocument: "after", runValidators: true }
        );
        if (!reminder) {
            return res.status(409).json({
                success: false,
                message: "Reminder status changed before this update",
            });
        }
        if (
            (status === "Skipped" || status === "Cancelled") &&
            reminder.previousOccurrenceId
        ) {
            const previous = await Reminder.findOne({
                _id: reminder.previousOccurrenceId,
                userId: req.user._id,
            });
            if (previous) {
                previous.nextOccurrence = null;
                await previous.save();
            }
        }
        return res.status(200).json({
            success: true,
            message: `Reminder ${status.toLowerCase()}`,
            reminder,
        });
    } catch (error) {
        console.error(`Set Reminder ${status} Error:`, error);
        return res.status(500).json({
            success: false,
            message: `Failed to ${status.toLowerCase()} reminder`,
        });
    }
};

const deleteReminder = async (req, res) => {
    try {
        const result = await findOwnedReminder(req.params.id, req.user._id);
        if (result.error) {
            return res.status(result.error.status).json({
                success: false,
                message: result.error.message,
            });
        }
        const reminder = result.reminder;
        if (reminder.isRecurring && reminder.seriesId) {
            await Reminder.updateMany(
                {
                    userId: req.user._id,
                    seriesId: reminder.seriesId,
                    occurrenceNumber: { $gt: reminder.occurrenceNumber },
                    status: "Pending",
                },
                { $set: { status: "Cancelled", nextOccurrence: null } }
            );
        }
        await Reminder.deleteOne({ _id: reminder._id, userId: req.user._id });
        return res.status(200).json({
            success: true,
            message: "Reminder deleted successfully",
        });
    } catch (error) {
        console.error("Delete Reminder Error:", error);
        return res.status(500).json({ success: false, message: "Failed to delete reminder" });
    }
};

module.exports = {
    createReminder,
    getReminders,
    getReminderById,
    updateReminder,
    deleteReminder,
    completeReminder,
    skipReminder: updateTerminalStatus("Skipped"),
    cancelReminder: updateTerminalStatus("Cancelled"),
    getUpcomingReminders,
    getOverdueReminders,
    getReminderSummary,
    getRemindersByCrop,
    addCalendarInterval,
};
