const jwt = require("jsonwebtoken");
const User = require("../models/User");

module.exports = async function protect(req, res, next) {
    const deny = () => res.status(401).json({ success: false, message: "Invalid or expired authentication" });
    const token = /^Bearer +([^\s]+)$/i.exec(req.headers?.authorization || "")?.[1];
    if (!token) return deny();
    let claims;
    try {
        claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
        return deny();
    }
    if (typeof claims.id !== "string" || !/^[a-f\d]{24}$/i.test(claims.id) ||
        !Number.isFinite(claims.exp)) return deny();

    try {
        const user = await User.findById(claims.id).select("name email phone role isVerified deletedAt createdAt updatedAt").lean();
        if (!user || user.isVerified === false || user.deletedAt != null ||
            (user.role === "Admin" && user.isVerified !== true)) return deny();
        // Preserve the id virtual used by existing modules with a lean projection.
        req.user = { ...user, id: String(user._id) };
    } catch {
        return res.status(503).json({ success: false, message: "Account check unavailable" });
    }
    next();
};
