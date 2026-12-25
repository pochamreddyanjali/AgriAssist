const mongoose = require("mongoose");

const ACTIVITY_TYPES = [
    "Irrigation",
    "Fertilizer",
    "Pesticide",
    "Harvesting",
    "General",
];
const PRIORITIES = ["Low", "Medium", "High"];
const STATUSES = ["Pending", "Completed", "Skipped", "Overdue", "Cancelled"];
const RECURRENCE_FREQUENCIES = [
    "None",
    "Daily",
    "Weekly",
    "Monthly",
    "Custom",
];

const occurrenceHistorySchema = new mongoose.Schema(
    {
        occurrenceNumber: { type: Number, required: true },
        event: {
            type: String,
            enum: [
                "Scheduled",
                "Rescheduled",
                "RecurrenceUpdated",
                "Completed",
                "Skipped",
                "Cancelled",
            ],
            required: true,
        },
        dueDate: { type: Date, required: true },
        occurredAt: { type: Date, required: true, default: Date.now },
        notes: { type: String, trim: true, maxlength: 1000, default: "" },
    },
    { _id: false }
);

const reminderSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        cropId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Crop",
            default: null,
        },
        activityType: {
            type: String,
            enum: ACTIVITY_TYPES,
            required: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 160,
        },
        description: {
            type: String,
            trim: true,
            maxlength: 2000,
            default: "",
        },
        dueDate: { type: Date, required: true },
        dueTime: {
            type: String,
            trim: true,
            default: null,
            validate: {
                validator: (value) =>
                    value === null ||
                    value === undefined ||
                    /^([01]\d|2[0-3]):[0-5]\d$/.test(value),
                message: "dueTime must use HH:mm 24-hour format",
            },
        },
        priority: {
            type: String,
            enum: PRIORITIES,
            default: "Medium",
            required: true,
        },
        status: {
            type: String,
            enum: STATUSES,
            default: "Pending",
            required: true,
        },
        isRecurring: { type: Boolean, default: false, required: true },
        recurrenceFrequency: {
            type: String,
            enum: RECURRENCE_FREQUENCIES,
            default: "None",
            required: true,
        },
        recurrenceInterval: {
            type: Number,
            default: null,
            validate: {
                validator: (value) =>
                    value === null ||
                    value === undefined ||
                    (Number.isInteger(value) && value > 0),
                message: "recurrenceInterval must be a positive integer",
            },
        },
        recurrenceAnchorDay: {
            type: Number,
            default: null,
            validate: {
                validator: (value) =>
                    value === null ||
                    value === undefined ||
                    (Number.isInteger(value) && value >= 1 && value <= 31),
                message: "recurrenceAnchorDay must be between 1 and 31",
            },
        },
        recurrenceEndDate: { type: Date, default: null },
        nextOccurrence: { type: Date, default: null },
        completedAt: { type: Date, default: null },
        completionNotes: {
            type: String,
            trim: true,
            maxlength: 1000,
            default: "",
        },
        seriesId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Reminder",
            default: null,
        },
        occurrenceNumber: {
            type: Number,
            default: 1,
            validate: {
                validator: (value) =>
                    Number.isInteger(value) && value > 0,
                message: "occurrenceNumber must be a positive integer",
            },
        },
        previousOccurrenceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Reminder",
            default: null,
        },
        nextOccurrenceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Reminder",
            default: null,
        },
        occurrenceHistory: {
            type: [occurrenceHistorySchema],
            default: [],
        },
    },
    { timestamps: true }
);

reminderSchema.pre("validate", function validateRecurrence() {
    if (this.activityType !== "General" && !this.cropId) {
        this.invalidate(
            "cropId",
            "Activity-specific reminders must be linked to a crop"
        );
    }

    if (this.isRecurring) {
        if (this.recurrenceFrequency === "None") {
            this.invalidate(
                "recurrenceFrequency",
                "Recurring reminders need a recurrence frequency"
            );
        }
        if (
            this.recurrenceFrequency === "Custom" &&
            (!Number.isInteger(this.recurrenceInterval) ||
                this.recurrenceInterval <= 0)
        ) {
            this.invalidate(
                "recurrenceInterval",
                "Custom recurrence needs a positive integer interval"
            );
        }
        if (
            this.recurrenceFrequency !== "Custom" &&
            this.recurrenceInterval !== null &&
            this.recurrenceInterval !== undefined
        ) {
            this.invalidate(
                "recurrenceInterval",
                "recurrenceInterval is only used for Custom recurrence"
            );
        }
        if (
            this.recurrenceFrequency === "Monthly" &&
            (!Number.isInteger(this.recurrenceAnchorDay) ||
                this.recurrenceAnchorDay < 1 ||
                this.recurrenceAnchorDay > 31)
        ) {
            this.invalidate(
                "recurrenceAnchorDay",
                "Monthly recurrence needs an anchor day between 1 and 31"
            );
        }
        if (
            this.recurrenceFrequency !== "Monthly" &&
            this.recurrenceAnchorDay !== null &&
            this.recurrenceAnchorDay !== undefined
        ) {
            this.invalidate(
                "recurrenceAnchorDay",
                "recurrenceAnchorDay is only used for Monthly recurrence"
            );
        }
        if (
            this.recurrenceEndDate &&
            this.dueDate &&
            this.recurrenceEndDate < this.dueDate
        ) {
            this.invalidate(
                "recurrenceEndDate",
                "recurrenceEndDate cannot be before dueDate"
            );
        }
    } else {
        if (this.recurrenceFrequency !== "None") {
            this.invalidate(
                "recurrenceFrequency",
                "Non-recurring reminders must use recurrenceFrequency None"
            );
        }
        if (this.recurrenceInterval !== null && this.recurrenceInterval !== undefined) {
            this.invalidate(
                "recurrenceInterval",
                "Non-recurring reminders cannot have a recurrenceInterval"
            );
        }
        if (this.recurrenceAnchorDay !== null && this.recurrenceAnchorDay !== undefined) {
            this.invalidate(
                "recurrenceAnchorDay",
                "Non-recurring reminders cannot have a recurrenceAnchorDay"
            );
        }
        if (this.recurrenceEndDate) {
            this.invalidate(
                "recurrenceEndDate",
                "Non-recurring reminders cannot have a recurrenceEndDate"
            );
        }
    }
});

reminderSchema.index({ userId: 1, dueDate: 1 });
reminderSchema.index({ userId: 1, status: 1, dueDate: 1 });
reminderSchema.index({ userId: 1, status: 1, _id: 1, dueDate: 1 });
reminderSchema.index({ userId: 1, cropId: 1, dueDate: 1 });
reminderSchema.index({ userId: 1, nextOccurrence: 1 });
reminderSchema.index(
    { seriesId: 1, occurrenceNumber: 1 },
    {
        unique: true,
        partialFilterExpression: { seriesId: { $type: "objectId" } },
    }
);

module.exports = mongoose.model("Reminder", reminderSchema);
module.exports.ACTIVITY_TYPES = ACTIVITY_TYPES;
module.exports.PRIORITIES = PRIORITIES;
module.exports.STATUSES = STATUSES;
module.exports.RECURRENCE_FREQUENCIES = RECURRENCE_FREQUENCIES;
