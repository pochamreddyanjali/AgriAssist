const GovernmentScheme = require("../models/GovernmentScheme");
const { isValidObjectId, parsePagination } = require("./financeValidation");
const { categories, states, governmentLevels, statuses } = require("./governmentSchemeOptions");

const publishedFilter = { deletedAt: null, status: "active" };
const publicProjection = [
    "name", "shortName", "slug", "description", "shortDescription",
    "governmentLevel", "applicableStates", "category", "department",
    "benefits", "eligibility", "requiredDocuments", "applicationProcess",
    "officialWebsite", "applicationUrl", "helpline", "applicationStartDate",
    "applicationDeadline", "eligibilityRules", "sourceUrls", "status",
    "lastVerifiedAt", "publishedAt", "updatedAt",
].join(" ");

const searchKeys = ["search", "category", "governmentLevel", "state"];
const sortFields = ["name", "updatedAt", "publishedAt", "applicationDeadline"];

class SchemeInputError extends Error {}

function validateQuery(query, allowedKeys) {
    for (const [key, value] of Object.entries(query)) {
        if (!allowedKeys.includes(key) || typeof value !== "string") {
            throw new SchemeInputError("Invalid scheme query parameter");
        }
    }
}

function buildSchemeFilter(query, admin = false) {
    const filter = admin ? {} : { ...publishedFilter };
    if (query.search !== undefined) {
        const text = query.search.trim();
        if (text.length > 120) throw new SchemeInputError("Search is limited to 120 characters");
        if (text) {
            if (text.includes("\0")) throw new SchemeInputError("Invalid search character");
            const literal = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const pattern = new RegExp(literal, "i");
            // Keep the state applicability alternatives independent of the search alternatives.
            filter.$and = [{ $or: [{ name: pattern }, { shortName: pattern }, { description: pattern }] }];
        }
    }
    if (query.category !== undefined) {
        if (!Object.hasOwn(categories, query.category)) throw new SchemeInputError("Invalid category");
        filter.category = query.category;
    }
    if (query.governmentLevel !== undefined) {
        if (!governmentLevels.includes(query.governmentLevel)) {
            throw new SchemeInputError("Invalid governmentLevel");
        }
        filter.governmentLevel = query.governmentLevel;
    }
    if (query.state !== undefined) {
        if (!Object.hasOwn(states, query.state)) throw new SchemeInputError("Invalid state");
        filter.$or = [
            { applicableStates: query.state },
            { governmentLevel: "central", applicableStates: { $size: 0 } },
        ];
    }
    if (admin && query.status !== undefined) {
        if (!statuses.includes(query.status)) throw new SchemeInputError("Invalid status");
        filter.status = query.status;
    }
    return filter;
}

function listOptions(query, admin = false, saved = false) {
    const keys = [...searchKeys, "page", "limit", "sort", "order"];
    if (admin) keys.push("status");
    validateQuery(query, keys);
    for (const key of ["page", "limit"]) {
        if (query[key] !== undefined && !/^[1-9]\d{0,5}$/.test(query[key])) {
            throw new SchemeInputError(`${key} must be a positive integer up to 999999`);
        }
    }
    const { page, limit, skip } = parsePagination(query);
    const { sort = saved ? "savedAt" : "name", order = sort === "savedAt" ? "desc" : "asc" } = query;
    if (!(sortFields.includes(sort) || (saved && sort === "savedAt")) || !["asc", "desc"].includes(order)) {
        throw new SchemeInputError("Invalid sort field or order");
    }
    const direction = order === "asc" ? 1 : -1;
    const filter = buildSchemeFilter(query, admin);
    return {filter,page,limit,skip,sort,direction};
}

async function listSchemes(query, admin = false) {
    const {filter,page,limit,skip,sort,direction} = listOptions(query,admin);
    const results = GovernmentScheme.find(filter)
        .sort({ [sort]: direction, _id: direction }).skip(skip).limit(limit);
    if (!admin) results.select(publicProjection);
    const [schemes, total] = await Promise.all([
        results.lean(),
        GovernmentScheme.countDocuments(filter),
    ]);
    return {
        schemes,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    };
}

function schemeId(req) {
    if (!isValidObjectId(req.params.id)) throw new SchemeInputError("Invalid scheme ID");
    return req.params.id;
}

const schemeNotFound = (res) =>
    res.status(404).json({ success: false, message: "Scheme not found" });

const schemeHandler = (handler) => async (req, res) => {
    try {
        return await handler(req, res);
    } catch (error) {
        if (error instanceof SchemeInputError) {
            return res.status(400).json({ success: false, message: error.message });
        }
        if (error.name === "ValidationError" || error.name === "CastError") {
            return res.status(400).json({ success: false, message: "Invalid scheme data" });
        }
        if (error.code === 11000) {
            return res.status(409).json({ success: false, message: "Scheme slug already exists" });
        }
        if (error.name === "VersionError" || error.name === "DocumentNotFoundError") {
            return res.status(409).json({ success: false, message: "Scheme changed. Reload and retry." });
        }
        return res.status(500).json({ success: false, message: "Could not process scheme request" });
    }
};

module.exports = {
    listOptions,
    publishedFilter, publicProjection, searchKeys, validateQuery, buildSchemeFilter,
    listSchemes, schemeId, schemeNotFound, schemeHandler, SchemeInputError,
};
