const { states } = require("./governmentSchemeOptions");

const stateIds = Object.keys(states);
const ownershipValues = ["owner", "tenant", "both"];
const factors = { Hectare: 1, Acre: 0.40468564224, Cent: 0.0040468564224 };
const isObject = value => value !== null && typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype;

class ProfileInputError extends Error {}

function normalizeArea(input) {
    if (!isObject(input) || Object.keys(input).length !== 2 ||
        !Object.hasOwn(input, "amount") || !Object.hasOwn(input, "unit")) {
        throw new ProfileInputError("Provide landholding amount and unit.");
    }
    const { amount, unit } = input;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
        throw new ProfileInputError("Landholding must be a finite, non-negative number.");
    }
    if (typeof unit !== "string" || !Object.hasOwn(factors, unit)) {
        throw new ProfileInputError("Choose Hectare, Acre or Cent.");
    }
    const hectares = amount * factors[unit];
    if (!Number.isFinite(hectares) || (amount > 0 && hectares === 0)) {
        throw new ProfileInputError("Landholding is outside the supported numeric range.");
    }
    return hectares;
}

const fields = new Map([
    ["stateId", ["stateId", value => {
        if (!stateIds.includes(value)) throw new ProfileInputError("Choose a supported state or union territory.");
        return value;
    }]],
    ["landOwnership", ["landOwnership", value => {
        if (!ownershipValues.includes(value)) throw new ProfileInputError("Choose owner, tenant or both.");
        return value;
    }]],
    ["landholding", ["totalLandholdingHectares", normalizeArea]],
]);

function profileUpdate(body) {
    if (!isObject(body)) throw new ProfileInputError("Provide a farming profile object.");
    const set = {}, unset = {};
    for (const [key, value] of Object.entries(body)) {
        if (!fields.has(key)) throw new ProfileInputError("Unsupported farming profile field.");
        const [field, validate] = fields.get(key);
        const path = "farmingProfile." + field;
        if (value === null) unset[path] = 1;
        else set[path] = validate(value);
    }
    return {
        ...(Object.keys(set).length && {$set: set}),
        ...(Object.keys(unset).length && {$unset: unset}),
    };
}

module.exports = { stateIds, ownershipValues, profileUpdate, ProfileInputError };
