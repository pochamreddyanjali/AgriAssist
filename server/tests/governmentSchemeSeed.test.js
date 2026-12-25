/* global require */
const test = require("node:test");
const assert = require("node:assert/strict");
const Model = require("../models/GovernmentScheme");
const { loadDataset, validateDataset, runSeed } = require("../scripts/seedGovernmentSchemes");
const logger = { log() {}, error() {} };

test("five records follow GS 1 classification and remain unpublished", async () => {
    const { schemes, errors } = await validateDataset(await loadDataset());
    assert.deepEqual(errors, []);
    assert.deepEqual(schemes.map(s => [s.slug, s.category]), [
        ["pm-kisan", "income_support"], ["pmfby", "crop_insurance"],
        ["kisan-credit-card", "agricultural_credit"], ["rythu-bharosa", "income_support"],
        ["rythu-bima", "other"],
    ]);
    for (const s of schemes) {
        const state = s.slug.startsWith("rythu-");
        assert.equal(s.governmentLevel, state ? "state" : "central");
        assert.deepEqual([...s.applicableStates], state ? ["IN-TS"] : []);
        assert.equal(s.status, "unverified");
        for (const f of ["verifiedBy","lastVerifiedAt","publishedAt","applicationUrl"]) assert.equal(s[f], undefined);
    }
});

test("default status and duplicate detection", async () => {
    const [r] = await loadDataset();
    delete r.status;
    const { schemes, errors } = await validateDataset([r,r]);
    assert.equal(schemes[0].status, "unverified");
    assert.match(errors[0], /Record 2: duplicate slug/);
});

test("rejects schema violations and managed fields", async () => {
    const [r] = await loadDataset();
    for (const patch of [{category:"bad"}, {governmentment:"bad"}, {governmentLevel:"state"},
        {status:"active"}, {verifiedBy:null}, {officialWebsite:"bad"}]) {
        assert.equal((await validateDataset([{...r,...patch}])).errors.length, 1);
    }
});

test("offline modes, ambiguous flags and invalid final record never connect", async () => {
    let calls = 0;
    const options = {logger, connect(){ calls++; throw Error(); }, disconnect(){ calls++; }};
    for (const flags of [[], ["--dry-run"]]) assert.equal(await runSeed(flags,options),0);
    for (const flags of [["apply"], ["--apply","--dry-run"]]) assert.equal(await runSeed(flags,options),1);
    options.readDataset = async () => [...await loadDataset(), null];
    assert.equal(await runSeed(["--apply"],options),1);
    assert.equal(calls,0);
});

for (const mode of ["existing","insert","race","unrelated duplicate"]) {
    test("isolated import " + mode, async t => {
        const [r] = await loadDataset();
        const original = Object.freeze({slug:r.slug, name:"Admin edit", status:"active"});
        let stored = mode === "existing" ? original : null;
        let saves = 0, closed = false;
        t.mock.method(Model.prototype,"save",async function(){
            saves++;
            if (mode === "insert") { stored = this; return; }
            if (mode === "race") stored = original;
            throw Object.assign(Error(),{code:11000});
        });
        const code = await runSeed(["--apply"],{
            readDataset:()=>[r], logger, connect(){}, disconnect(){closed=true;},
            model:{async exists(filter){ assert.deepEqual(filter,{slug:r.slug}); return stored; }},
        });
        assert.equal(code,mode === "unrelated duplicate" ? 1 : 0);
        assert.equal(closed,true);
        assert.equal(saves,mode === "existing" ? 0 : 1);
        if (mode === "existing" || mode === "race") assert.equal(stored,original);
        if (mode === "insert") assert.equal(stored.status,"unverified");
    });
}
