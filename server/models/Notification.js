const mongoose = require("mongoose");

const NOTIFICATION_TYPES = [
    "reminder_upcoming",
    "reminder_due",
    "reminder_overdue",
    "general",
];
const PRIORITIES = ["Low", "Medium", "High"];

const notificationSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        reminderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Reminder",
            default: null,
        },
        cropId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Crop",
            default: null,
        },
        occurrenceNumber: {
            type: Number,
            min: 1,
            default: null,
        },
        type: {
            type: String,
            enum: NOTIFICATION_TYPES,
            required: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 160,
        },
        message: {
            type: String,
            required: true,
            trim: true,
            maxlength: 1000,
        },
        priority: {
            type: String,
            enum: PRIORITIES,
            default: "Medium",
            required: true,
        },
        isRead: { type: Boolean, default: false, required: true },
        readAt: { type: Date, default: null },
        scheduledFor: { type: Date, default: null },
        deduplicationKey: {
            type: String,
            required: true,
            trim: true,
            maxlength: 220,
        },
        scheduleSignature: {
            type: String,
            default: null,
            maxlength: 64,
        },
        archivedAt: { type: Date, default: null },
        deletedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

notificationSchema.index({ userId: 1, deletedAt: 1, createdAt: -1 });
notificationSchema.index({
    userId: 1,
    deletedAt: 1,
    archivedAt: 1,
    isRead: 1,
    createdAt: -1,
});
notificationSchema.index({
    userId: 1,
    reminderId: 1,
    archivedAt: 1,
    deletedAt: 1,
    _id: 1,
});
notificationSchema.index(
    { userId: 1, deduplicationKey: 1 },
    { unique: true }
);

module.exports = mongoose.model("Notification", notificationSchema);
module.exports.NOTIFICATION_TYPES = NOTIFICATION_TYPES;
module.exports.PRIORITIES = PRIORITIES;
