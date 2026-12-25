const express = require("express");
const protect = require("../middleware/authMiddleware");
const {
    createReminder,
    getReminders,
    getReminderSummary,
    getUpcomingReminders,
    getOverdueReminders,
    getRemindersByCrop,
    getReminderById,
    updateReminder,
    deleteReminder,
    completeReminder,
    skipReminder,
    cancelReminder,
} = require("../controllers/reminderController");

const router = express.Router();

router.use(protect);

router.post("/", createReminder);
router.get("/summary", getReminderSummary);
router.get("/upcoming", getUpcomingReminders);
router.get("/overdue", getOverdueReminders);
router.get("/crop/:cropId", getRemindersByCrop);
router.get("/", getReminders);
router.get("/:id", getReminderById);
router.put("/:id", updateReminder);
router.delete("/:id", deleteReminder);
router.patch("/:id/complete", completeReminder);
router.patch("/:id/skip", skipReminder);
router.patch("/:id/cancel", cancelReminder);

module.exports = router;
