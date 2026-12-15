const User = require("../models/User");
const Crop = require("../models/Crop");
const Scheme = require("../models/GovernmentScheme");
const { markBookmarks } = require("./schemeBookmarkController");
const { evaluateScheme, outcomes } = require("../utils/schemeRecommendation");
const {
    listOptions, publicProjection, schemeHandler, SchemeInputError,
} = require("../utils/governmentSchemeQueries");

const getRecommendations = schemeHandler(async (req, res) => {
    const id = String(req.user?._id ?? "");
    const deny = () => res.status(401).json({ success: false, message: "Invalid or expired authentication" });
    if (!/^[a-f0-9]{24}$/i.test(id)) return deny();

    const { outcome, ...query } = req.query;
    if (outcome !== undefined && !outcomes.includes(outcome)) {
        throw new SchemeInputError("Invalid recommendation outcome");
    }
    const { filter, page, limit, skip, sort, direction } = listOptions(query);
    const account = await User.findOne({
        _id: id, deletedAt: null, isVerified: { $ne: false },
    }).setOptions({ strictQuery: false })
        .select("farmingProfile.stateId farmingProfile.totalLandholdingHectares farmingProfile.landOwnership -_id").lean();
    if (!account) return deny();

    const [crops, candidates] = await Promise.all([
        Crop.find({ userId: id, status: "Active" }).select("cropName currentStage status -_id").lean(),
        Scheme.find(filter).select(publicProjection).sort({ [sort]: direction, _id: direction }).lean(),
    ]);
    let schemes = candidates.map(scheme => ({
        ...scheme, recommendation: evaluateScheme(scheme, account.farmingProfile ?? {}, crops),
    }));
    if (outcome !== undefined) schemes = schemes.filter(s => s.recommendation.outcome === outcome);
    if (query.sort === undefined && query.order === undefined) {
        // Stable sorting preserves the original name and ID order within each outcome.
        schemes.sort((a, b) => outcomes.indexOf(a.recommendation.outcome) - outcomes.indexOf(b.recommendation.outcome));
    }
    const total = schemes.length;
    return res.json({
        success: true,
        schemes: await markBookmarks(req, schemes.slice(skip, skip + limit)),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
        notice: "Use these comparisons for guidance. Confirm official eligibility and current application availability with the scheme authority.",
    });
});

module.exports = { getRecommendations };
