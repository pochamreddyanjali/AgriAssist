const Notification = require("../models/Notification");
const { NOTIFICATION_TYPES } = require("../models/Notification");
const { isValidObjectId } = require("../utils/financeValidation");
const {
    syncReminderNotifications,
} = require("../services/notificationService");

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE_NUMBER = 1000000;

const parsePagination = (query) => {
    const parse = (value, fallback, maximum) => {
        if (value === undefined) return { value: fallback };
        if (
            typeof value !== "string" ||
            !/^\d+$/.test(value) ||
            Number(value) < 1
        ) {
            return { error: "Pagination values must be positive integers" };
        }
        return { value: Math.min(Number(value), maximum) };
    };

    const pageResult = parse(query.page, 1, MAX_PAGE_NUMBER);
    if (pageResult.error) return pageResult;
    const limitResult = parse(query.limit, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    if (limitResult.error) return limitResult;

    return {
        page: pageResult.value,
        limit: limitResult.value,
        skip: (pageResult.value - 1) * limitResult.value,
    };
};

const isBooleanFilter = (value) => value === "true" || value === "false";

const getNotifications = async (req, res) => {
    try {
        const pagination = parsePagination(req.query);
        if (pagination.error) {
            return res.status(400).json({
                success: false,
                message: pagination.error,
            });
        }

        const filter = { userId: req.user._id, deletedAt: null };
        if (req.query.isRead !== undefined) {
            if (!isBooleanFilter(req.query.isRead)) {
                return res.status(400).json({
                    success: false,
                    message: "isRead must be true or false",
                });
            }
            filter.isRead = req.query.isRead === "true";
            if (!filter.isRead) filter.archivedAt = null;
        }
        if (req.query.type !== undefined) {
            if (!NOTIFICATION_TYPES.includes(req.query.type)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid notification type",
                });
            }
            filter.type = req.query.type;
        }
        if (req.query.activeOnly !== undefined) {
            if (!isBooleanFilter(req.query.activeOnly)) {
                return res.status(400).json({
                    success: false,
                    message: "activeOnly must be true or false",
                });
            }
            if (req.query.activeOnly === "true") filter.archivedAt = null;
        }

        const [notifications, total] = await Promise.all([
            Notification.find(filter)
                .sort({ createdAt: -1, _id: -1 })
                .skip(pagination.skip)
                .limit(pagination.limit),
            Notification.countDocuments(filter),
        ]);
        return res.status(200).json({
            success: true,
            notifications,
            pagination: {
                total,
                page: pagination.page,
                limit: pagination.limit,
                totalPages:
                    Math.ceil(total / pagination.limit) || 1,
            },
        });
    } catch (error) {
        console.error("List Notifications Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch notifications",
        });
    }
};

const getUnreadCount = async (req, res) => {
    try {
        const count = await Notification.countDocuments({
            userId: req.user._id,
            isRead: false,
            archivedAt: null,
            deletedAt: null,
        });
        return res.status(200).json({ success: true, unreadCount: count });
    } catch (error) {
        console.error("Unread Notification Count Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch unread notification count",
        });
    }
};

const getNotificationById = async (req, res) => {
    if (!isValidObjectId(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid notification ID",
        });
    }
    try {
        const notification = await Notification.findOne({
            _id: req.params.id,
            userId: req.user._id,
            deletedAt: null,
        });
        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found",
            });
        }
        return res.status(200).json({ success: true, notification });
    } catch (error) {
        console.error("Get Notification Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch notification",
        });
    }
};

const syncNotifications = async (req, res) => {
    try {
        const result = await syncReminderNotifications(req.user._id);
        return res.status(200).json({
            success: true,
            generatedCount: result.generatedCount,
            unreadCount: result.unreadCount,
        });
    } catch (error) {
        console.error("Synchronize Notifications Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to synchronize notifications",
        });
    }
};

const markNotificationRead = async (req, res) => {
    if (!isValidObjectId(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid notification ID",
        });
    }
    try {
        let notification = await Notification.findOneAndUpdate(
            {
                _id: req.params.id,
                userId: req.user._id,
                deletedAt: null,
                isRead: false,
            },
            { $set: { isRead: true, readAt: new Date() } },
            { new: true, runValidators: true }
        );
        if (!notification) {
            notification = await Notification.findOne({
                _id: req.params.id,
                userId: req.user._id,
                deletedAt: null,
            });
        }
        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found",
            });
        }
        return res.status(200).json({ success: true, notification });
    } catch (error) {
        console.error("Mark Notification Read Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to mark notification as read",
        });
    }
};

const markAllNotificationsRead = async (req, res) => {
    try {
        const result = await Notification.updateMany(
            {
                userId: req.user._id,
                isRead: false,
                deletedAt: null,
            },
            { $set: { isRead: true, readAt: new Date() } }
        );
        const unreadCount = await Notification.countDocuments({
            userId: req.user._id,
            isRead: false,
            archivedAt: null,
            deletedAt: null,
        });
        return res.status(200).json({
            success: true,
            modifiedCount: result.modifiedCount || 0,
            unreadCount,
        });
    } catch (error) {
        console.error("Mark All Notifications Read Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to mark notifications as read",
        });
    }
};

const deleteNotification = async (req, res) => {
    if (!isValidObjectId(req.params.id)) {
        return res.status(400).json({
            success: false,
            message: "Invalid notification ID",
        });
    }
    try {
        const now = new Date();
        const notification = await Notification.findOneAndUpdate(
            {
                _id: req.params.id,
                userId: req.user._id,
                deletedAt: null,
            },
            {
                $set: {
                    deletedAt: now,
                    isRead: true,
                    readAt: now,
                },
            },
            { new: true, runValidators: true }
        );
        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found",
            });
        }
        return res.status(200).json({
            success: true,
            message: "Notification deleted",
            notification,
        });
    } catch (error) {
        console.error("Delete Notification Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete notification",
        });
    }
};

const clearReadNotifications = async (req, res) => {
    try {
        const now = new Date();
        const result = await Notification.updateMany(
            {
                userId: req.user._id,
                isRead: true,
                deletedAt: null,
            },
            { $set: { deletedAt: now } }
        );
        return res.status(200).json({
            success: true,
            deletedCount: result.modifiedCount || 0,
        });
    } catch (error) {
        console.error("Clear Read Notifications Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to clear read notifications",
        });
    }
};

module.exports = {
    clearReadNotifications,
    deleteNotification,
    getNotificationById,
    getNotifications,
    getUnreadCount,
    markAllNotificationsRead,
    markNotificationRead,
    syncNotifications,
};
