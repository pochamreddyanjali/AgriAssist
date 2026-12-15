const express = require("express");
const protect = require("../middleware/authMiddleware");
const {
    getSchemes, getSchemeById, getSchemeCategories, getSchemeStates, getSchemeSummary,
} = require("../controllers/governmentSchemeController");
const { getRecommendations } = require("../controllers/schemeRecommendationController");

const router = express.Router();
router.use(protect);
router.use((_req,res,next)=>{res.set("Cache-Control","private, no-store");next();});
router.get("/", getSchemes);
router.get("/categories", getSchemeCategories);
router.get("/states", getSchemeStates);
router.get("/summary", getSchemeSummary);
const bookmarks = require("../controllers/schemeBookmarkController");
router.get("/bookmarks", bookmarks.list);
router.get("/recommendations", getRecommendations);
router.post("/:id/bookmark", bookmarks.save);
router.delete("/:id/bookmark", bookmarks.remove);
router.get("/:id", getSchemeById);

module.exports = router;
