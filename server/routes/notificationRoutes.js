const express = require("express");
const protect = require("../middleware/authMiddleware");
const {
    clearReadNotifications,
    deleteNotification,
    getNotificationById,
    getNotifications,
    getUnreadCount,
    markAllNotificationsRead,
    markNotificationRead,
    syncNotifications,
} = require("../controllers/notificationController");

const router = express.Router();

router.use(protect);

router.get("/unread-count", getUnreadCount);
router.post("/sync", syncNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.delete("/clear-read", clearReadNotifications);
router.get("/", getNotifications);
router.get("/:id", getNotificationById);
router.patch("/:id/read", markNotificationRead);
router.delete("/:id", deleteNotification);

module.exports = router;
