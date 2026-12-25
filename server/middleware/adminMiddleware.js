// Mount after protect, which reloads the account on every request.
module.exports = function requireAdmin(req, res, next) {
    if (!req.user?._id || req.user.isVerified !== true || req.user.deletedAt != null) {
        return res.status(401).json({ success: false, message: "Authentication required" });
    }
    if (req.user.role !== "Admin") {
        return res.status(403).json({ success: false, message: "Administrator access required" });
    }
    next();
};
