/* global require, module, process, __dirname */
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const mongoose = require("mongoose");
const GovernmentScheme = require("../models/GovernmentScheme");
const { parseValidDate } = require("../utils/financeValidation");

const datasetPath = path.join(__dirname, "../data/governmentSchemes.json");
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const managedFields = [
    "_id", "__v", "createdBy", "updatedBy", "verifiedBy", "lastVerifiedAt",
    "publishedAt", "createdAt", "updatedAt", "deletedAt",
];
const reviewFields = [
    "benefits", "eligibility", "requiredDocuments", "applicationProcess",
    "applicationUrl", "applicationStartDate", "applicationDeadline", "helpline",
    "eligibilityRules",
];

async function loadDataset() {
    return JSON.parse(await readFile(datasetPath, "utf8"));
}

async function validateDataset(dataset) {
    if (!Array.isArray(dataset) || dataset.length === 0) {
        return { schemes: [], errors: ["Dataset must contain a nonempty array of records."] };
    }

    const schemes = [];
    const errors = [];
    const slugs = new Set();
    for (const [index, record] of dataset.entries()) {
        const label = `Record ${index + 1}`;
        if (!record || typeof record !== "object" || Array.isArray(record)) {
            errors.push(`${label}: expected a scheme object.`);
            continue;
        }
        if (typeof record.slug !== "string" || record.slug !== record.slug.trim() ||
            !slugPattern.test(record.slug) ||
            record.slug.length > 160) {
            errors.push(`${label}: invalid slug.`);
            continue;
        }
        if (slugs.has(record.slug)) {
            errors.push(`${label}: duplicate slug.`);
            continue;
        }
        slugs.add(record.slug);
        if (managedFields.some((field) => Object.hasOwn(record, field)) ||
            (Object.hasOwn(record, "status") && record.status !== "unverified")) {
            errors.push(`${label}: imported schemes must be unverified and cannot set audit fields.`);
            continue;
        }
        try {
            const input = { ...record };
            for (const field of ["applicationStartDate", "applicationDeadline"]) {
                if (input[field] == null) continue;
                let timestamp = typeof input[field] === "string" ? input[field].trim() : "";
                if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) {
                    const time = field === "applicationDeadline" ? "23:59:59.999" : "00:00:00";
                    timestamp += `T${time}+05:30`;
                }
                const date = /(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp) && parseValidDate(timestamp);
                if (!date) throw new Error(field);
                input[field] = date;
            }
            const scheme = new GovernmentScheme(input, null, { strict: "throw" });
            await scheme.validate();
            const hasOfficialSource = scheme.sourceUrls.some((source) =>
                /\.(?:gov|nic)\.in$/i.test(new URL(source).hostname));
            if (!hasOfficialSource) {
                errors.push(`${label}: provide at least one source on a gov.in or nic.in host.`);
                continue;
            }
            schemes.push(scheme);
        } catch (error) {
            const fields = error.name === "ValidationError"
                ? Object.keys(error.errors).join(", ")
                : ["applicationStartDate", "applicationDeadline"].includes(error.message)
                    ? error.message
                    : "unknown or invalid field";
            errors.push(`${label}: schema validation failed (${fields}).`);
        }
    }
    return { schemes, errors };
}

async function connectForImport() {
    if (!process.env.MONGO_URI) throw new Error('Missing MONGO_URI');
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
    await GovernmentScheme.collection.createIndex({ slug: 1 }, { unique: true });
}

async function importSchemes(schemes, model, logger) {
    const counts = { inserted: 0, skipped: 0, failed: 0 };
    for (const scheme of schemes) {
        const filter = { slug: scheme.slug };
        try {
            if (await model.exists(filter)) {
                counts.skipped++;
                continue;
            }
            await scheme.save();
            counts.inserted++;
        } catch (error) {
            if (error.code === 11000 && await model.exists(filter).catch(() => false)) {
                counts.skipped++;
                continue;
            }
            counts.failed++;
            logger.error(`Could not insert scheme ${scheme.slug}.`);
        }
    }
    return counts;
}

async function runSeed(args, {
    readDataset = loadDataset,
    connect = connectForImport,
    disconnect = () => mongoose.disconnect(),
    model = GovernmentScheme,
    logger = console,
} = {}) {
    if (args.length > 1 || (args.length === 1 && !["--dry-run", "--apply"].includes(args[0]))) {
        logger.error("Usage: node scripts/seedGovernmentSchemes.js [--dry-run | --apply]");
        return 1;
    }

    let dataset;
    try {
        dataset = await readDataset();
    } catch {
        logger.error("Could not read or parse the government scheme JSON dataset.");
        return 1;
    }
    const { schemes, errors } = await validateDataset(dataset);
    logger.log(`Dataset validation: ${schemes.length} valid, ${errors.length} invalid.`);
    if (errors.length) {
        for (const error of errors) logger.error(error);
        return 1;
    }

    for (const scheme of schemes) {
        const missing = reviewFields.filter((field) =>
            scheme[field] == null || scheme[field] === "" ||
            (Array.isArray(scheme[field]) && scheme[field].length === 0));
        const review = missing.length ? ` Missing or unknown: ${missing.join(", ")}.` : "";
        logger.log(`${scheme.slug}: unverified.${review}`);
    }
    if (args[0] !== "--apply") {
        logger.log("Offline validation complete. Application availability was not assessed.");
        return 0;
    }

    let counts = { inserted: 0, skipped: 0, failed: schemes.length };
    let disconnected = true;
    try {
        await connect();
        counts = await importSchemes(schemes, model, logger);
    } catch {
        logger.error("Import could not complete. Check MONGO_URI and the unique slug index.");
    } finally {
        try {
            await disconnect();
        } catch {
            disconnected = false;
            logger.error("Could not close the database connection cleanly.");
        }
    }
    logger.log(`Import result: ${counts.inserted} inserted, ${counts.skipped} skipped, ${counts.failed} failed.`);
    return counts.failed || !disconnected ? 1 : 0;
}

if (require.main === module) {
    runSeed(process.argv.slice(2)).then((code) => {
        process.exitCode = code;
    }).catch(() => {
        console.error("Government scheme import could not complete.");
        process.exitCode = 1;
    });
}

module.exports = { loadDataset, validateDataset, runSeed };
