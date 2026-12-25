const GovernmentScheme = require("../models/GovernmentScheme");
const { categories, states, governmentLevels } = require("../utils/governmentSchemeOptions");
const {
    publishedFilter, publicProjection, searchKeys, validateQuery, buildSchemeFilter,
    listSchemes, schemeId, schemeNotFound, schemeHandler,
} = require("../utils/governmentSchemeQueries");

const options = (labels) =>
    Object.entries(labels).map(([id, label]) => ({ id, label }));

const {markBookmarks} = require("./schemeBookmarkController");
const getSchemes = schemeHandler(async (req, res) => {
    const result = await listSchemes(req.query);
    return res.json({success:true,...result,schemes:await markBookmarks(req,result.schemes)});
});

const getSchemeById = schemeHandler(async (req, res) => {
    const scheme = await GovernmentScheme.findOne({ ...publishedFilter, _id: schemeId(req) })
        .select(publicProjection).lean();
    if (!scheme) return schemeNotFound(res);
    const [marked] = await markBookmarks(req,[scheme]);
    return res.json({ success: true, scheme:marked });
});

const getSchemeCategories = (_req, res) =>
    res.json({ success: true, categories: options(categories) });

const getSchemeStates = (_req, res) =>
    res.json({ success: true, states: options(states) });

const getSchemeSummary = schemeHandler(async (req, res) => {
    validateQuery(req.query, searchKeys);
    const groups = await GovernmentScheme.aggregate([
        { $match: buildSchemeFilter(req.query) },
        {
            $group: {
                _id: { category: "$category", governmentLevel: "$governmentLevel" },
                count: { $sum: 1 },
            },
        },
    ]);
    const byCategory = Object.fromEntries(Object.keys(categories).map((id) => [id, 0]));
    const byGovernmentLevel = Object.fromEntries(governmentLevels.map((id) => [id, 0]));
    let total = 0;
    for (const { _id: { category, governmentLevel }, count } of groups) {
        byCategory[category] += count;
        byGovernmentLevel[governmentLevel] += count;
        total += count;
    }
    return res.json({ success: true, summary: { total, byCategory, byGovernmentLevel } });
});

module.exports = {
    getSchemes, getSchemeById, getSchemeCategories, getSchemeStates, getSchemeSummary,
};
