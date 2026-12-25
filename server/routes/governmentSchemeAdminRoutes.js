const router = require("express").Router();
const protect = require("../middleware/authMiddleware");
const requireAdmin = require("../middleware/adminMiddleware");
const schemes = require("../controllers/governmentSchemeAdminController");

router.use(protect, requireAdmin);
router.get("/", schemes.adminListSchemes);
router.get("/:id", schemes.adminGetScheme);
router.post("/", schemes.createScheme);
router.put("/:id", schemes.updateScheme);
router.patch("/:id/status", schemes.changeSchemeStatus);
router.patch("/:id/verify", schemes.verifyScheme);
router.delete("/:id", schemes.deleteScheme);

module.exports = router;
