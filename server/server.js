const path = require("path");

require("dotenv").config({
    path: [
        path.resolve(__dirname, ".env"),
        path.resolve(__dirname, "../.env"),
    ],
});

const express = require("express");
const cors = require("cors");

const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");

const weatherRoutes = require("./routes/weatherRoutes");
const communityRoutes = require("./routes/communityRoutes");
const expenseRoutes = require("./routes/expenseRoutes");
const revenueRoutes = require("./routes/revenueRoutes");
const financeRoutes = require("./routes/financeRoutes");
const cropRoutes = require("./routes/cropRoutes");
const farmingActivityRoutes = require("./routes/farmingActivityRoutes");
const reminderRoutes = require("./routes/reminderRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const governmentSchemeRoutes = require("./routes/governmentSchemeRoutes");

// ===============================
// Connect Database
// ===============================
connectDB();

// ===============================
// Initialize Express
// ===============================
const app = express();

// ===============================
// Middlewares
// ===============================
const corsOrigins = (process.env.CORS_ORIGINS || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            callback(null, !origin || corsOrigins.includes(origin));
        },
        methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Authorization", "Content-Type"],
        optionsSuccessStatus: 204,
    })
);
app.use(express.json());

// ===============================
// Home Route
// ===============================
app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "🌾 Welcome to AgriAssist API",
    });
});

// ===============================
// Routes
// ===============================
app.use("/api/auth", authRoutes);
app.use("/api/weather", weatherRoutes);
app.use("/api/community", communityRoutes);
app.use("/api/expenses", expenseRoutes);
app.use("/api/revenues", revenueRoutes);
app.use("/api/finance", financeRoutes);
app.use("/api/crops", cropRoutes);
app.use("/api/activities", farmingActivityRoutes);
app.use("/api/reminders", reminderRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/schemes", governmentSchemeRoutes);
app.use("/api/admin/schemes", require("./routes/governmentSchemeAdminRoutes"));

// ===============================
// Handle Invalid Routes
// ===============================
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route Not Found",
    });
});

// ===============================
// Start Server
// ===============================
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});
