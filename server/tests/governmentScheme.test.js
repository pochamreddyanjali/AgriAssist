const assert = require("node:assert/strict");
const test = require("node:test");
const Scheme = require("../models/GovernmentScheme");
const farmer = require("../controllers/governmentSchemeController");
const admin = require("../controllers/governmentSchemeAdminController");
const router = require("../routes/governmentSchemeRoutes");
const protect = require("../middleware/authMiddleware");

const id = "650000000000000000000001";
const administrator = { _id: "650000000000000000000002", role: "Admin" };
const fixture = {
    name: "Synthetic test scheme",
    slug: "synthetic-test-scheme",
    description: "Synthetic fixture for model validation",
    category: "irrigation",
    governmentLevel: "central",
    officialWebsite: "https://example.test",
};
// Reserved example host passed as a string to exercise the publication domain rule.
const sourceUrls = ["https://example-fixture.gov.in"];
const verified = {
    status: "active",
    sourceUrls,
    publishedAt: new Date(0),
    lastVerifiedAt: new Date(0),
    verifiedBy: administrator._id,
};

async function request(handler, overrides = {}) {
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
    await handler({ user: [farmer.getSchemes, farmer.getSchemeById].includes(handler) ? { _id: id } : undefined, params: { id }, query: {}, body: {}, headers: {}, ...overrides }, res);
    return res;
}

const adminRequest = (handler, overrides = {}) =>
    request(handler, { user: administrator, ...overrides });

function stubSave(t) {
    t.mock.method(Scheme.prototype, "save", async function save() {
        await this.validate();
        return this;
    });
}

function matches(record, query) {
    return Object.entries(query).every(([key, value]) => {
        if (key === "$or") return value.some((branch) => matches(record, branch));
        if (key === "$and") return value.every((branch) => matches(record, branch));
        if (value instanceof RegExp) return typeof record[key] === "string" && value.test(record[key]);
        if (value?.$size !== undefined) return record[key]?.length === value.$size;
        if (Array.isArray(record[key])) return record[key].includes(value);
        return record[key] === value;
    });
}

const records = [
    { ...fixture, _id: id, name: "A National", shortName: "Water", applicableStates: [] },
    { ...fixture, _id: "650000000000000000000003", name: "B Restricted", applicableStates: ["IN-TS"] },
    { ...fixture, _id: "650000000000000000000004", name: "C Telangana", governmentLevel: "state", applicableStates: ["IN-TS"], category: "subsidy" },
    { ...fixture, _id: "650000000000000000000005", name: "D Restricted", applicableStates: ["IN-AP"] },
    { ...fixture, _id: "650000000000000000000006", name: "E Andhra Pradesh", governmentLevel: "state", applicableStates: ["IN-AP"] },
].map((record) => ({ ...verified, deletedAt: null, ...record }));
for (const [index, status] of ["unverified", "inactive", "expired", "active"].entries()) {
    records.push({
        ...records[0],
        _id: `65000000000000000000001${index}`,
        status,
        deletedAt: status === "active" ? new Date() : null,
    });
}

function stubReads(t) {
    t.mock.method(require("../models/SchemeBookmark"), "find", ()=>({select:()=>({lean:async()=>[]})}));
    t.mock.method(Scheme, "find", (filter) => {
        let schemes = records.filter((record) => matches(record, filter));
        const query = {
            sort: (order) => {
                const [key, direction] = Object.entries(order)[0];
                schemes.sort((a, b) => String(a[key]).localeCompare(String(b[key])) * direction);
                return query;
            },
            skip: (offset) => { schemes = schemes.slice(offset); return query; },
            limit: (limit) => { schemes = schemes.slice(0, limit); return query; },
            select: (projection) => {
                assert.doesNotMatch(projection, /verifiedBy|createdBy|updatedBy|deletedAt|__v/);
                return query;
            },
            lean: async () => schemes,
        };
        return query;
    });
    t.mock.method(Scheme, "countDocuments", async (filter) =>
        records.filter((record) => matches(record, filter)).length);
    t.mock.method(Scheme, "findOne", (filter) => ({
        select: () => ({
            lean: async () => records.find((record) => matches(record, filter)) || null,
        }),
    }));
    t.mock.method(Scheme, "aggregate", async ([{ $match }]) =>
        records.filter((record) => matches(record, $match)).map(({ category, governmentLevel }) => ({
            _id: { category, governmentLevel }, count: 1,
        })));
}

test("model validates a new scheme and defaults to unverified, nationwide and unknown eligibility", async () => {
    const scheme = new Scheme(fixture);
    await scheme.validate();
    assert.equal(scheme.status, "unverified");
    assert.deepEqual([...scheme.applicableStates], []);
    assert.equal(scheme.eligibilityRules, undefined);
    assert.equal(scheme.applicationDeadline, undefined);
    await new Scheme({ ...fixture, governmentLevel: "state", applicableStates: ["IN-TS"] }).validate();
});

for (const [name, overrides, field] of [
    ["required name", { name: "" }, "name"],
    ["required description", { description: null }, "description"],
    ["invalid slug", { slug: "../test" }, "slug"],
    ["invalid category", { category: "wrong" }, "category"],
    ["invalid government level", { governmentLevel: "regional" }, "governmentLevel"],
    ["invalid status", { status: "draft" }, "status"],
    ["invalid state", { applicableStates: ["IN-XX"] }, "applicableStates.0"],
    ["missing state applicability", { governmentLevel: "state" }, "applicableStates"],
    ["inverted dates", { applicationStartDate: "2026-02-02", applicationDeadline: "2026-02-01" }, "applicationDeadline"],
    ["negative landholding", { eligibilityRules: { minLandholdingHectares: -1 } }, "eligibilityRules.minLandholdingHectares"],
    ["inverted landholding", { eligibilityRules: { minLandholdingHectares: 2, maxLandholdingHectares: 1 } }, "eligibilityRules.maxLandholdingHectares"],
    ["invalid structured states", { eligibilityRules: { applicableStates: ["invalid"] } }, "eligibilityRules.applicableStates.0"],
    ["unsafe website", { officialWebsite: "javascript:alert(1)" }, "officialWebsite"],
    ["unsafe application link", { applicationUrl: "data:text/plain,Foo" }, "applicationUrl"],
    ["credentials in source URL", { sourceUrls: ["https://user@example.test"] }, "sourceUrls.0"],
    ["invalid list length", { benefits: Array(31).fill("Synthetic text") }, "benefits"],
    ["publication without verification", { status: "active" }, "status"],
    ["publication without official source", { ...verified, sourceUrls: ["https://gov.in.example.test"] }, "status"],
]) {
    test(`model rejects ${name}`, async () => {
        await assert.rejects(new Scheme({ ...fixture, ...overrides }).validate(), (error) => {
            assert.ok(error.errors[field], error.message);
            return true;
        });
    });
}

test("list combines nationwide, state-level and state-restricted central schemes", async (t) => {
    stubReads(t);
    const list = (query) => request(farmer.getSchemes, { query });
    const { body } = await list({ state: "IN-TS", limit: "2", page: "2" });
    assert.deepEqual(body.schemes.map((scheme) => scheme.name), ["C Telangana"]);
    assert.deepEqual(body.pagination, { page: 2, limit: 2, total: 3, totalPages: 2 });
    const central = await list({ state: "IN-TS", governmentLevel: "central", order: "desc" });
    assert.deepEqual(central.body.schemes.map((scheme) => scheme.name), ["B Restricted", "A National"]);
    const state = await list({ state: "IN-AP", category: "irrigation", governmentLevel: "state" });
    assert.deepEqual(state.body.schemes.map((scheme) => scheme.name), ["E Andhra Pradesh"]);
    const empty = await list({ category: "soil_health", limit: "999" });
    assert.deepEqual(empty.body.schemes, []);
    assert.deepEqual(empty.body.pagination, { page: 1, limit: 100, total: 0, totalPages: 1 });
});

test("list rejects malformed, injected and unknown query values", async (t) => {
    stubReads(t);
    for (const search of ["National", "fixture"]) {
        assert.ok((await request(farmer.getSchemes, { query: { search } })).body.pagination.total > 0);
    }
    for (const query of [
        { search: { $ne: "" } }, { search: "x".repeat(121) }, { search: "\0" },
        { state: ["IN-TS"] }, { state: "IN-XX" }, { category: "constructor" },
        { governmentLevel: "wrong" }, { page: "2x" }, { limit: "0" },
        { sort: "$where" }, { order: "random" }, { status: "active" },
    ]) {
        assert.equal((await request(farmer.getSchemes, { query })).statusCode, 400);
    }
});

test("detail, listing and summary share the published visibility policy", async (t) => {
    stubReads(t);
    assert.equal((await request(farmer.getSchemeById)).statusCode, 200);
    assert.equal((await request(farmer.getSchemeById, { params: { id: "bad" } })).statusCode, 400);
    for (const record of records.slice(5)) {
        const result = await request(farmer.getSchemeById, { params: { id: record._id } });
        assert.equal(result.statusCode, 404);
    }
    const publicList = await request(farmer.getSchemes);
    assert.equal(publicList.body.pagination.total, 5);
    const { body: { summary } } = await request(farmer.getSchemeSummary, { query: { state: "IN-TS" } });
    assert.equal(summary.total, 3);
    assert.deepEqual(summary.byGovernmentLevel, { central: 2, state: 1 });
    assert.equal(summary.byCategory.irrigation, 2);
    assert.equal(summary.byCategory.subsidy, 1);
    assert.equal(summary.byCategory.soil_health, 0);
    const empty = await request(farmer.getSchemeSummary, { query: { category: "soil_health" } });
    assert.equal(empty.body.summary.total, 0);
    assert.equal((await adminRequest(admin.adminListSchemes)).body.pagination.total, records.length);
});

test("router uses Bearer protection, exposes directory and bookmark routes and exposes option labels", async () => {
    assert.equal(router.stack[0].handle, protect);
    assert.equal((await request(protect)).statusCode, 401);
    assert.deepEqual(router.stack.filter(l=>l.route).map(({ route }) => [route.path, Object.keys(route.methods)]), [
        ["/", ["get"]], ["/categories", ["get"]], ["/states", ["get"]],
        ["/summary", ["get"]], ["/bookmarks",["get"]], ["/recommendations", ["get"]],
        ["/:id/bookmark",["post"]], ["/:id/bookmark",["delete"]], ["/:id", ["get"]],
    ]);
    const states = (await request(farmer.getSchemeStates)).body.states;
    assert.equal(states.length, 36);
    assert.ok(states.some(({ id: code, label }) => code === "IN-TS" && label === "Telangana"));
    assert.equal((await request(farmer.getSchemeCategories)).body.categories.length, 10);
});

test("admin handlers reject unauthorized writes and derive identity from the authenticated actor", async (t) => {
    stubSave(t);
    for (const handler of [admin.createScheme, admin.updateScheme, admin.verifyScheme,
        admin.changeSchemeStatus, admin.deleteScheme]) {
        assert.equal((await request(handler)).statusCode, 401);
        assert.equal((await request(handler, { user: { _id: id, role: "Farmer" } })).statusCode, 403);
    }
    for (const body of [
        { ...fixture, createdBy: id }, { ...fixture, status: "active" },
        { ...fixture, name: { $ne: "" } }, { ...fixture, benefits: "wrong" },
        { ...fixture, applicationDeadline: "2026-02-30" },
        { ...fixture, eligibilityRules: { minLandholdingHectares: "2" } },
    ]) {
        assert.equal((await adminRequest(admin.createScheme, { body })).statusCode, 400);
    }
    const result = await adminRequest(admin.createScheme, {
        body: { ...fixture, applicationStartDate: "2026-01-01", applicationDeadline: "2026-01-01" },
    });
    assert.equal(result.statusCode, 201);
    assert.equal(result.body.scheme.status, "unverified");
    assert.equal(String(result.body.scheme.createdBy), administrator._id);
    assert.equal(String(result.body.scheme.updatedBy), administrator._id);
    assert.equal(result.body.scheme.applicationStartDate.toISOString(), "2025-12-31T18:30:00.000Z");
    assert.equal(result.body.scheme.applicationDeadline.toISOString(), "2026-01-01T18:29:59.999Z");
});

test("admin verifies explicitly, invalidates edited content and soft-deletes", async (t) => {
    stubSave(t);
    const data = { ...fixture, _id: id, eligibilityRules: { minLandholdingHectares: 1 } };
    let stored = data;
    t.mock.method(Scheme, "findOne", async (filter) => {
        assert.deepEqual(filter, { _id: id, deletedAt: null });
        return stored.deletedAt ? null : Scheme.hydrate(stored);
    });
    t.mock.method(Scheme, "findById", () => ({ lean: async () => stored }));
    assert.equal((await adminRequest(admin.changeSchemeStatus, { body: { status: "active" } })).statusCode, 400);
    assert.equal((await adminRequest(admin.verifyScheme)).statusCode, 400);
    stored = { ...data, sourceUrls };
    assert.equal((await adminRequest(admin.verifyScheme, { body: { verifiedBy: id } })).statusCode, 400);
    const result = await adminRequest(admin.verifyScheme);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.scheme.status, "active");
    assert.equal(String(result.body.scheme.verifiedBy), administrator._id);
    assert.ok(result.body.scheme.lastVerifiedAt instanceof Date);
    stored = result.body.scheme.toObject();
    const unchanged = await adminRequest(admin.updateScheme, { body: { name: fixture.name } });
    assert.equal(unchanged.body.scheme.status, "active");
    const updated = await adminRequest(admin.updateScheme, {
        body: { eligibilityRules: { maxLandholdingHectares: 5 } },
    });
    assert.equal(updated.body.scheme.eligibilityRules.minLandholdingHectares, 1);
    assert.equal(updated.body.scheme.eligibilityRules.maxLandholdingHectares, 5);
    assert.equal(updated.body.scheme.description, fixture.description);
    assert.equal(updated.body.scheme.status, "unverified");
    assert.equal(updated.body.scheme.lastVerifiedAt, undefined);
    assert.equal(updated.body.scheme.verifiedBy, undefined);
    stored = updated.body.scheme.toObject();
    const removed = await adminRequest(admin.deleteScheme);
    assert.ok(removed.body.scheme.deletedAt instanceof Date);
    stored = removed.body.scheme.toObject();
    assert.equal((await adminRequest(admin.adminGetScheme)).statusCode, 200);
    assert.equal((await adminRequest(admin.verifyScheme)).statusCode, 404);
});

test("duplicate slugs and concurrent changes return sanitized conflicts", async (t) => {
    let error = Object.assign(new Error("Internal duplicate information"), { code: 11000 });
    t.mock.method(Scheme.prototype, "save", async () => { throw error; });
    const duplicate = await adminRequest(admin.createScheme, { body: fixture });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.body.message, "Scheme slug already exists");
    const slugIndex = Scheme.schema.indexes().find(([fields]) => fields.slug === 1);
    assert.equal(slugIndex[1].unique, true);
    error = Object.assign(new Error("Internal version information"), { name: "VersionError" });
    t.mock.method(Scheme, "findOne", async () => Scheme.hydrate({ _id: id, ...fixture }));
    const conflict = await adminRequest(admin.updateScheme, { body: { shortName: "Test" } });
    assert.equal(conflict.statusCode, 409);
    assert.doesNotMatch(conflict.body.message, /Internal/);
});

test("stale review cannot mutate or publish a newer version", async t => {
    t.mock.method(Scheme, "findOne", async () => Scheme.hydrate({ ...fixture, _id:id, sourceUrls, __v:2 }));
    stubSave(t);
    for (const handler of [admin.updateScheme, admin.verifyScheme, admin.changeSchemeStatus, admin.deleteScheme]) {
        assert.equal((await adminRequest(handler, {query:{expectedVersion:"1"}})).statusCode,409);
    }
    assert.equal((await adminRequest(admin.verifyScheme,{query:{expectedVersion:"2"}})).statusCode,200);
});

test("literal search from first character across all three fields respects publication", async t => {
    stubReads(t);
    for (const [search,total] of [["w",1],["  WaT  ",1],["aTiOnAl",1],["A Nat",1],["iXtUr",5],["",5],["   ",5],[".*",0],["x".repeat(120),0]]) {
        const query = { search };
        const {body} = await request(farmer.getSchemes,{query});
        assert.equal(body.pagination.total,total,search);
        assert.equal(body.schemes.length,total);
        assert.ok(body.schemes.every(s=>s.status==="active" && !s.deletedAt));
        assert.equal((await request(farmer.getSchemeSummary,{query})).body.summary.total,total);
    }
});

test("regex metacharacters match only literal punctuation", () => {
    const { buildSchemeFilter } = require("../utils/governmentSchemeQueries");
    for (const search of [".*","[","(a+)+","a|b","^$","{2}","?","\\d","$ne"]) {
        const filter = buildSchemeFilter({search});
        assert.ok(matches({...records[0],name:"prefix "+search+" suffix"},filter));
        assert.ok(!matches(records[0],filter));
    }
});

test("partial matches intersect state and other filters before sorting and pagination",async t=>{
    stubReads(t);
    const query={search:"iXt",state:"IN-TS",category:"irrigation",governmentLevel:"central",order:"desc",page:"2",limit:"1"};
    const {body}=await request(farmer.getSchemes,{query});
    assert.deepEqual(body.pagination,{page:2,limit:1,total:2,totalPages:2});
    assert.equal(body.schemes[0].name,"A National");
    const restricted=await request(farmer.getSchemes,{query:{...query,page:"1",search:"sTri"}});
    assert.deepEqual(restricted.body.schemes.map(s=>s.name),["B Restricted"]);
    const result=await adminRequest(admin.adminListSchemes,{query:{...query,page:"1",status:"unverified",search:"aTe"}});
    assert.equal(result.body.pagination.total,1);
    assert.equal(result.body.schemes[0].status,"unverified");
    assert.equal((await adminRequest(admin.adminListSchemes,{query:{search:{$ne:null}}})).statusCode,400);
});

test("scheme URL fields accept absolute web links and reject ambiguous inputs", async () => {
    const valid = [
        "https://fixture.example.gov.in",
        "http://fixture.example.nic.in/path?x=a%20b#section",
        "https://fixture.example.test:8443/path?q=one/two#part",
        "  https://fixture.example.test/path  ",
    ];
    const invalid = [
        "https:///fixture.example.gov.in",
        "https:/fixture.example.gov.in",
        "https\\:/fixture.example.gov.in",
        "https://",
        "https://?host=fixture.example.gov.in",
        "//fixture.example.gov.in",
        "/path",
        "javascript:alert(1)",
        "data:text/html,test",
        "https://user:pass@fixture.example.gov.in",
        "https://@fixture.example.gov.in",
        "https://fixture..example.gov.in",
        "https://-fixture.example.gov.in",
        "https://fixture.example.gov.in:",
        "https://%66ixture.example.gov.in",
        "https://127.1/",
        "https://fixture.example.gov.in/path\u0000suffix",
    ];
    for (const url of valid) {
        const scheme = new Scheme({ ...fixture, officialWebsite: url, applicationUrl: url, sourceUrls: [url] });
        await scheme.validate();
        assert.equal(scheme.officialWebsite, url.trim());
    }
    for (const url of invalid) {
        const scheme = new Scheme({ ...fixture, officialWebsite: url, applicationUrl: url, sourceUrls: [url] });
        await assert.rejects(scheme.validate(), error => {
            for (const field of ["officialWebsite", "applicationUrl", "sourceUrls.0"]) {
                assert.ok(error.errors[field], field + " accepted " + JSON.stringify(url));
            }
            return true;
        });
    }
});

test("publication requires a valid governmental hostname, not a similar string", async () => {
    for (const url of [
        "https://fixture.example.gov.in",
        "http://fixture.example.nic.in/path?x=a%20b#section",
    ]) {
        await new Scheme({ ...fixture, ...verified, sourceUrls: [url] }).validate();
    }
    for (const url of [
        "https://fixture.gov.in.example.test",
        "https://fixture-gov.in",
        "https://fixture.example.test/path?source=gov.in",
        "https:///fixture.example.gov.in",
    ]) {
        await assert.rejects(
            new Scheme({ ...fixture, ...verified, sourceUrls: [url] }).validate(),
            error => Boolean(error.errors.status),
        );
    }
});
