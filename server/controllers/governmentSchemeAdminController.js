const GovernmentScheme = require("../models/GovernmentScheme");
const { parseValidDate } = require("../utils/financeValidation");
const { statuses } = require("../utils/governmentSchemeOptions");
const {
    listSchemes, schemeId, schemeNotFound, schemeHandler, SchemeInputError,
} = require("../utils/governmentSchemeQueries");

const contentFields = {
    name: "string",
    shortName: "string",
    slug: "string",
    description: "string",
    shortDescription: "string",
    governmentLevel: "string",
    applicableStates: "list",
    category: "string",
    department: "string",
    benefits: "list",
    eligibility: "list",
    requiredDocuments: "list",
    applicationProcess: "list",
    officialWebsite: "string",
    applicationUrl: "string",
    helpline: "string",
    applicationStartDate: "date",
    applicationDeadline: "date",
    eligibilityRules: "rules",
    sourceUrls: "list",
};

const ruleFields = {
    applicableStates: "list",
    applicableCrops: "list",
    minLandholdingHectares: "number",
    maxLandholdingHectares: "number",
    farmerCategories: "list",
    landOwnership: "string",
};

function parseApplicationDate(value, field) {
    if (typeof value !== "string") throw new SchemeInputError(`Invalid ${field}`);
    let timestamp = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) {
        const time = field === "applicationDeadline" ? "23:59:59.999" : "00:00:00";
        timestamp += `T${time}+05:30`;
    }
    const date = /(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp) && parseValidDate(timestamp);
    if (!date) throw new SchemeInputError(`${field} must be an ISO date or timestamp with timezone`);
    return date;
}

function readFields(body, allowed) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new SchemeInputError("Provide a scheme object");
    }
    const fields = {};
    for (const [key, value] of Object.entries(body)) {
        if (!Object.hasOwn(allowed, key)) {
            throw new SchemeInputError("Request contains unsupported fields");
        }
        const type = allowed[key];
        if (value === null && type !== "list") {
            fields[key] = null;
        } else if (type === "list" && Array.isArray(value) &&
            value.every((item) => typeof item === "string")) {
            fields[key] = value;
        } else if (type === "rules") {
            fields[key] = readFields(value, ruleFields);
        } else if (type === "date") {
            fields[key] = parseApplicationDate(value, key);
        } else if (type === typeof value && (type !== "number" || Number.isFinite(value))) {
            fields[key] = value;
        } else {
            throw new SchemeInputError(`Invalid ${key}`);
        }
    }
    return fields;
}

function clearVerification(scheme) {
    scheme.status = "unverified";
    scheme.set({ verifiedBy: undefined, lastVerifiedAt: undefined, publishedAt: undefined });
}

// The actor comes from the existing authentication middleware's database-backed user.
const adminHandler = (handler) => schemeHandler(async (req, res) => {
    if (!req.user?._id) return res.status(401).json({ success: false, message: "Authentication required" });
    if (req.user.role !== "Admin") {
        return res.status(403).json({ success: false, message: "Administrator access required" });
    }
    return handler(req, res, req.user._id);
});

const adminListSchemes = adminHandler(async (req, res) =>
    res.json({ success: true, ...await listSchemes(req.query, true) }));

const adminGetScheme = adminHandler(async (req, res) => {
    const scheme = await GovernmentScheme.findById(schemeId(req)).lean();
    if (!scheme) return schemeNotFound(res);
    return res.json({ success: true, scheme });
});

const createScheme = adminHandler(async (req, res, actor) => {
    const scheme = new GovernmentScheme({
        ...readFields(req.body, contentFields),
        createdBy: actor,
        updatedBy: actor,
    });
    await scheme.save();
    return res.status(201).json({ success: true, scheme });
});

const changeScheme = (change) => adminHandler(async (req, res, actor) => {
    const scheme = await GovernmentScheme.findOne({ _id: schemeId(req), deletedAt: null });
    if (!scheme) return schemeNotFound(res);
    const expected = req.query?.expectedVersion;
    if (expected !== undefined && expected !== String(scheme.__v)) {
        return res.status(409).json({ success: false, message: "Scheme changed. Reload and review again." });
    }
    change(scheme, req.body, actor);
    scheme.updatedBy = actor;
    await scheme.save();
    return res.json({ success: true, scheme });
});

const updateScheme = changeScheme((scheme, body) => {
    const changes = readFields(body, contentFields);
    if (Object.keys(changes).length === 0) throw new SchemeInputError("Provide at least one scheme field");
    if (changes.eligibilityRules) {
        changes.eligibilityRules = {
            ...scheme.eligibilityRules?.toObject(),
            ...changes.eligibilityRules,
        };
    }
    scheme.set(changes);
    if (Object.keys(changes).some((key) => scheme.isModified(key))) clearVerification(scheme);
});

const verifyScheme = changeScheme((scheme, body, actor) => {
    readFields(body ?? {}, {});
    const now = new Date();
    scheme.verifiedBy = actor;
    scheme.lastVerifiedAt = now;
    scheme.publishedAt = now;
    scheme.status = "active";
});

const changeSchemeStatus = changeScheme((scheme, body) => {
    const { status } = readFields(body, { status: "string" });
    if (!statuses.includes(status)) throw new SchemeInputError("Invalid status");
    if (status === "unverified") clearVerification(scheme);
    else scheme.status = status;
});

const deleteScheme = changeScheme((scheme) => {
    scheme.deletedAt = new Date();
});

module.exports = {
    adminListSchemes, adminGetScheme, createScheme, updateScheme, verifyScheme,
    changeSchemeStatus, deleteScheme,
};
