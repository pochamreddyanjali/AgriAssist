const { states } = require("./governmentSchemeOptions");

const outcomes = ["potential_match", "more_information_needed", "criteria_not_met"];
const growingStages = new Set(["Sowing", "Germination", "Vegetative", "Flowering", "Fruiting", "Maturity"]);
const normalizeCrop = name => typeof name === "string"
    ? name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase()
    : "";
const result = (key, status, explanation, issue) => ({
    key, status, explanation, ...(issue && { issue }),
});

function geography(key, allowed, stateId) {
    if (!Array.isArray(allowed) || !allowed.every(id => Object.hasOwn(states, id))) {
        return result(key, "unknown", "The recorded geographic restriction needs confirmation.", "ambiguous");
    }
    if (typeof stateId !== "string" || !Object.hasOwn(states, stateId)) {
        return result(key, "unknown", "Add your agricultural state to check this location requirement.", "farmer");
    }
    return allowed.includes(stateId)
        ? result(key, "matched", "Your selected agricultural state matches this recorded restriction.")
        : result(key, "not_matched", "Your selected agricultural state is outside this recorded restriction.");
}

function cropCriterion(allowed, crops) {
    const cultivated = new Set(), planned = new Set();
    for (const { cropName, currentStage, status } of crops) {
        if (status !== "Active") continue;
        const name = normalizeCrop(cropName);
        if (!name) continue;
        if (growingStages.has(currentStage)) cultivated.add(name);
        if (["Planned", "Land Preparation"].includes(currentStage)) planned.add(name);
    }
    const key = "applicableCrops";
    const match = allowed.find(name => cultivated.has(normalizeCrop(name)));
    if (match) return result(key, "matched", "Your registered active crop matches " + match + ".");
    if (allowed.some(name => planned.has(normalizeCrop(name)))) {
        return result(key, "unknown", "A matching crop is planned or in preparation. Current cultivation needs confirmation.", "farmer");
    }
    return result(key, "unknown", "No matching crop is confirmed by your active crop records. Check your crop records and the official requirements.", "farmer");
}

function ownership(requirement, declared) {
    const key = "landOwnership";
    if (requirement === "no_requirement") return result(key, "not_applicable", "The scheme records no ownership requirement.");
    if (!["owner", "tenant", "owner_or_tenant"].includes(requirement)) {
        return result(key, "unknown", "The recorded ownership requirement needs confirmation.", "ambiguous");
    }
    if (!["owner", "tenant", "both"].includes(declared)) {
        return result(key, "unknown", "Add your land ownership or tenancy relationship to check this requirement.", "farmer");
    }
    return requirement === declared || declared === "both" || requirement === "owner_or_tenant"
        ? result(key, "matched", "Your declared land relationship matches the recorded requirement.")
        : result(key, "not_matched", "Your declared land relationship differs from the recorded requirement.");
}

function evaluateScheme(scheme, profile = {}, crops = []) {
    const rules = scheme.eligibilityRules ?? {};
    const criteria = [];
    const area = profile.totalLandholdingHectares;
    const scope = scheme.applicableStates;
    if (scheme.governmentLevel === "central" && Array.isArray(scope) && !scope.length) {
        criteria.push(result("catalogGeography", "not_applicable", "The catalog lists nationwide geographic coverage."));
    } else if (Array.isArray(scope) && scope.length) {
        criteria.push(geography("catalogGeography", scope, profile.stateId));
    } else {
        criteria.push(result("catalogGeography", "unknown", "The scheme's catalog coverage needs confirmation.", "scheme"));
    }

    const structured = [];
    if (rules.applicableStates?.length) {
        structured.push(geography("applicableStates", rules.applicableStates, profile.stateId));
    }
    if (rules.applicableCrops?.length) structured.push(cropCriterion(rules.applicableCrops, crops));
    for (const key of ["minLandholdingHectares", "maxLandholdingHectares"]) {
        if (rules[key] == null) continue;
        // The schema has no landholding basis that can establish compatibility with a generic total.
        const areaNote = Number.isFinite(area) && area >= 0 ? "" : " A valid declared total is also unavailable.";
        structured.push(result(key, "unknown",
            "Confirm the scheme's landholding definition before comparing this threshold with a declared total." + areaNote, "ambiguous"));
    }
    if (rules.landOwnership != null) structured.push(ownership(rules.landOwnership, profile.landOwnership));
    if (rules.farmerCategories?.length) {
        structured.push(result("farmerCategories", "unknown",
            "Confirm the recorded farmer categories with the official scheme source.", "unsupported"));
    }
    criteria.push(...structured);
    if (!structured.some(criterion => criterion.status !== "not_applicable")) {
        criteria.push(result("structuredEligibility", "unknown", "The scheme has insufficient structured eligibility information.", "scheme"));
    }
    const outcome = criteria.some(c => c.status === "not_matched") ? outcomes[2]
        : criteria.some(c => c.status === "unknown") || !criteria.some(c => c.status === "matched") ? outcomes[1]
            : outcomes[0];

    const keysFor = issue => criteria.filter(c => c.issue === issue).map(c => c.key);
    return {
        outcome, criteria, missingFarmerInformation: keysFor("farmer"),
        missingSchemeInformation: keysFor("scheme"),
        unresolvedCriteria: [...keysFor("ambiguous"), ...keysFor("unsupported")],
    };
}

module.exports = { evaluateScheme, outcomes };
