const { Schema, model } = require("mongoose");
const {
    categories,
    states,
    governmentLevels,
    statuses,
} = require("../utils/governmentSchemeOptions");

const text = (maxlength, required = false) => ({
    type: String, trim: true, maxlength, required,
});

const list = (item, maxItems, defaultValue = []) => ({
    type: [item],
    default: defaultValue,
    castNonArrays: false,
    validate: {
        validator: (values) =>
            Array.isArray(values) && values.length <= maxItems &&
            values.every((value) => value != null),
        message: `Provide at most ${maxItems} non-null items`,
    },
});

const stateList = () => list({
    type: String, enum: Object.keys(states), required: true,
}, 36);

function parseWebUrl(value) {
    if (typeof value !== "string") return null;
    const input = value.trim();
    // Match the scheme catalog's URL rules before WHATWG URL can repair the authority.
    const authority = /^https?:\/\/([^/?#:@%]+)(?::\d+)?(?=[/?#]|$)/i.exec(input);
    if (!authority || /[\s\\]/u.test(input) ||
        [...input].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
    try {
        const url = new URL(input);
        const host = url.hostname.replace(/\.$/, "");
        if (url.username || url.password || !host.includes(".") || host.length > 253 ||
            !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return null;
        // Reject legacy IPv4 spellings that URL silently normalizes.
        if (/^[\d.]+$/.test(host) && authority[1] !== host) return null;
        return url;
    } catch {
        return null;
    }
}

const webUrl = (required = false) => ({
    ...text(2048, required),
    validate: {
        validator: (value) => value == null || Boolean(parseWebUrl(value)),
        message: "Provide a valid HTTP or HTTPS URL without credentials",
    },
});

const isGovernmentSource = (value) => {
    const url = parseWebUrl(value);
    return url !== null && /\.(?:gov|nic)\.in$/i.test(url.hostname);
};

const hectares = {
    type: Number,
    min: 0,
    validate: {
        validator: (value) => value == null || Number.isFinite(value),
        message: "Provide a finite area",
    },
};

const eligibilityRulesSchema = new Schema({
    applicableStates: { ...stateList(), default: undefined },
    applicableCrops: { ...list(text(100, true), 50), default: undefined },
    minLandholdingHectares: hectares,
    maxLandholdingHectares: hectares,
    farmerCategories: { ...list(text(100, true), 30), default: undefined },
    landOwnership: {
        type: String,
        enum: ["owner", "tenant", "owner_or_tenant", "no_requirement"],
    },
}, { _id: false, strict: "throw" });

const userReference = { type: Schema.Types.ObjectId, ref: "User" };

const schemeSchema = new Schema({
    name: text(200, true),
    shortName: text(80),
    slug: {
        ...text(160, true),
        lowercase: true,
        match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    description: text(8000, true),
    shortDescription: text(500),
    governmentLevel: { type: String, enum: governmentLevels, required: true },
    applicableStates: stateList(),
    category: { type: String, enum: Object.keys(categories), required: true },
    department: text(200),
    benefits: list(text(1000, true), 30),
    eligibility: list(text(1000, true), 30),
    requiredDocuments: list(text(500, true), 30),
    applicationProcess: list(text(1000, true), 30),
    officialWebsite: webUrl(true),
    applicationUrl: webUrl(),
    helpline: text(500),
    applicationStartDate: Date,
    applicationDeadline: Date,
    eligibilityRules: eligibilityRulesSchema,
    status: { type: String, enum: statuses, default: "unverified", required: true },
    sourceUrls: list(webUrl(true), 20),
    lastVerifiedAt: Date,
    publishedAt: Date,
    verifiedBy: userReference,
    createdBy: userReference,
    updatedBy: userReference,
    deletedAt: { type: Date, default: null },
}, { timestamps: true, optimisticConcurrency: true });

schemeSchema.pre("validate", function validateScheme() {
    if (!this.applicableStates?.length && this.governmentLevel === "state") {
        this.invalidate("applicableStates", "State schemes require an applicable state or union territory");
    }
    if (this.applicationStartDate && this.applicationDeadline &&
        this.applicationDeadline < this.applicationStartDate) {
        this.invalidate("applicationDeadline", "Deadline cannot precede the application start date");
    }
    const rules = this.eligibilityRules;
    if (rules?.maxLandholdingHectares != null &&
        rules.minLandholdingHectares != null &&
        rules.maxLandholdingHectares < rules.minLandholdingHectares) {
        this.invalidate("eligibilityRules.maxLandholdingHectares", "Maximum area cannot be below minimum area");
    }
    if (this.status === "active" && (
        !this.lastVerifiedAt || !this.verifiedBy || !this.publishedAt ||
        !this.sourceUrls?.some(isGovernmentSource)
    )) {
        this.invalidate("status", "Publication requires administrator verification and a gov.in or nic.in source URL");
    }
});

schemeSchema.index({ slug: 1 }, { unique: true });
schemeSchema.index({ deletedAt: 1, status: 1, name: 1, _id: 1 });
schemeSchema.index({ deletedAt: 1, status: 1, governmentLevel: 1, applicableStates: 1 });
schemeSchema.index({ deletedAt: 1, status: 1, category: 1 });
schemeSchema.index({ deletedAt: 1, status: 1, applicationDeadline: 1, _id: 1 });
schemeSchema.index({ deletedAt: 1, status: 1, updatedAt: 1, _id: 1 });
schemeSchema.index({ deletedAt: 1, status: 1, publishedAt: 1, _id: 1 });
schemeSchema.index({ name: "text", shortName: "text", description: "text" }, {
    default_language: "none",
});

module.exports = model("GovernmentScheme", schemeSchema);
