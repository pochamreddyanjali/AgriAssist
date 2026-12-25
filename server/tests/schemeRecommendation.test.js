const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateScheme } = require("../utils/schemeRecommendation");
const { getRecommendations } = require("../controllers/schemeRecommendationController");
const router = require("../routes/governmentSchemeRoutes");
const User = require("../models/User");
const Crop = require("../models/Crop");
const Scheme = require("../models/GovernmentScheme");
const Bookmark = require("../models/SchemeBookmark");
const { publicProjection } = require("../utils/governmentSchemeQueries");

const central = { governmentLevel: "central", applicableStates: [] };
const evaluate = (eligibilityRules, profile, crops, scope = central) =>
    evaluateScheme({ ...scope, eligibilityRules }, profile, crops);
const crop = (cropName, currentStage = "Sowing", status = "Active") => ({cropName, currentStage, status});
const criterion = (answer, key) => answer.criteria.find(rule => rule.key === key);

test("substantive supported rules match, and known failures override matches and unknowns", () => {
    const rules = { applicableStates: ["IN-TS"], applicableCrops: ["Rice"], landOwnership: "owner" };
    const profile = { stateId: "IN-TS", landOwnership: "both" };
    const crops = [crop("RICE")];
    assert.equal(evaluate(rules, profile, crops).outcome, "potential_match");
    for (const ownership of ["both", undefined]) {
        assert.equal(evaluate(rules, {...profile, stateId:"IN-AP", landOwnership:ownership}, crops).outcome, "criteria_not_met");
    }
    const unknown = evaluate(rules, {}, crops);
    assert.equal(unknown.outcome, "more_information_needed");
    assert.deepEqual(unknown.missingFarmerInformation, ["applicableStates", "landOwnership"]);
});

test("nationwide, absent or empty rules and no ownership requirement provide no substantive evidence", () => {
    for (const rules of [undefined, {}, {applicableStates:[]}, {landOwnership:"no_requirement"}]) {
        const answer = evaluate(rules);
        assert.equal(answer.outcome, "more_information_needed");
        assert.equal(criterion(answer, "catalogGeography").status, "not_applicable");
        assert.deepEqual(answer.missingSchemeInformation, ["structuredEligibility"]);
        assert.deepEqual(answer.missingFarmerInformation, []);
    }
});

test("restricted central and state coverage intersect nested eligibility restrictions", () => {
    for (const governmentLevel of ["central", "state"]) {
        const scope = {governmentLevel, applicableStates:["IN-TS"]};
        const rules = {applicableStates:["IN-AP"]};
        for (const stateId of ["IN-TS","IN-AP"]) {
            assert.equal(evaluate(rules,{stateId},[],scope).outcome,"criteria_not_met");
        }
        assert.equal(criterion(evaluate(rules,{},[],scope),"catalogGeography").status,"unknown");
        const match = evaluate({applicableStates:[],landOwnership:"owner"},{stateId:"IN-TS",landOwnership:"owner"},[],scope);
        assert.equal(match.outcome,"potential_match");
        assert.equal(criterion(match,"applicableStates"),undefined);
    }
});

test("crop matching normalizes whole names and ignores duplicates", () => {
    const rules = {applicableCrops:["Sweet Wheat","Rice","Cotton"]};
    for (const name of ["RICE"," cotton ","Ｓｗｅｅｔ　 Ｗｈｅａｔ"]) {
        const one = evaluate(rules,{},[crop(name)]);
        assert.equal(one.outcome,"potential_match");
        assert.deepEqual(evaluate(rules,{},[crop(name),crop(name)]),one);
    }
    for (const inventory of [[],[crop("Ric"),crop("Wheat")],[crop("Rice","Harvested","Completed")],
        [crop("Rice","Failed","Failed")],[crop("Rice","Harvested","Archived")],[crop("Rice","Harvested")]]) {
        assert.equal(criterion(evaluate(rules,{},inventory),"applicableCrops").status,"unknown");
    }
    for (const stage of ["Planned","Land Preparation"]) {
        const planned = evaluate(rules,{},[crop("Rice",stage)]);
        assert.equal(planned.outcome,"more_information_needed");
        assert.match(criterion(planned,"applicableCrops").explanation,/planned/);
    }
});

test("generic landholding is unresolved even at an exact bound or with a known tenure", () => {
    const rules = {minLandholdingHectares:0,maxLandholdingHectares:2,landOwnership:"owner"};
    for (const totalLandholdingHectares of [0,2,3,undefined,NaN,Infinity,-1,"1"]) {
        const answer = evaluate(rules,{totalLandholdingHectares,landOwnership:"both"});
        assert.equal(answer.outcome,"more_information_needed");
        assert.deepEqual(answer.unresolvedCriteria,["minLandholdingHectares","maxLandholdingHectares"]);
        const min = criterion(answer,"minLandholdingHectares");
        assert.equal(min.status,"unknown");
        if (totalLandholdingHectares === 0) assert.doesNotMatch(min.explanation,/unavailable/);
        if (totalLandholdingHectares === undefined) assert.match(min.explanation,/unavailable/);
        assert.deepEqual(answer.missingFarmerInformation,[]);
    }
});

test("ownership matrix and unresolved category rules", () => {
    for (const [landOwnership, expected] of [
        ["owner",["matched","not_matched","matched","unknown"]],
        ["tenant",["not_matched","matched","matched","unknown"]],
        ["owner_or_tenant",["matched","matched","matched","unknown"]],
        ["no_requirement",["not_applicable","not_applicable","not_applicable","not_applicable"]],
    ]) {
        for (const [index, declared] of ["owner","tenant","both",undefined].entries()) {
            assert.equal(criterion(evaluate({landOwnership},{landOwnership:declared}),"landOwnership").status,expected[index]);
        }
    }
    const categorized = evaluate({landOwnership:"owner",farmerCategories:["Fixture category"]},{landOwnership:"owner",role:"Farmer"});
    assert.equal(categorized.outcome,"more_information_needed");
    assert.deepEqual(categorized.unresolvedCriteria,["farmerCategories"]);
});

const owner = "1".repeat(24);
const id = digit => String(digit).repeat(24);
const entry = (digit, name, rules, extra) => ({
    ...central, _id:id(digit), name, category:"other", status:"active", deletedAt:null,
    eligibilityRules:rules, verifiedBy:"private", ...extra,
});
const records = [
    entry(2,"Test A",undefined),
    entry(3,"Test B",{landOwnership:"owner"}),
    entry(4,"Test B",{applicableCrops:["Rice"]}),
    entry(5,"Test Z",{landOwnership:"tenant"},{applicableStates:["IN-TS"]}),
    entry(6,"Hidden",{landOwnership:"owner"},{status:"unverified"}),
    entry(7,"Hidden",{}, {status:"inactive"}),
    entry(8,"Hidden",{}, {status:"expired"}),
    entry(9,"Hidden",{}, {deletedAt:new Date()}),
];
function matches(row, filter) {
    return Object.entries(filter).every(([key,value])=>{
        if (key === "$and") return value.every(branch=>matches(row,branch));
        if (key === "$or") return value.some(branch=>matches(row,branch));
        if (value instanceof RegExp) return value.test(row[key] ?? "");
        if (value?.$size !== undefined) return row[key]?.length === value.$size;
        if (Array.isArray(row[key])) return row[key].includes(value);
        return row[key] === value;
    });
}
function fixtures(t, input = records) {
    t.mock.method(User,"findOne",filter=>{
        assert.deepEqual(filter,{_id:owner,deletedAt:null,isVerified:{$ne:false}});
        return {setOptions:()=>({select:projection=>{
            assert.match(projection,/^farmingProfile\.stateId farmingProfile\.totalLandholdingHectares farmingProfile\.landOwnership -_id$/);
            return {lean:async()=>({farmingProfile:{stateId:"IN-TS",landOwnership:"owner"}})};
        }})};
    });
    t.mock.method(Crop,"find",filter=>{
        assert.deepEqual(filter,{userId:owner,status:"Active"});
        return {select:projection=>{
            assert.equal(projection,"cropName currentStage status -_id");
            return {lean:async()=>[crop("Rice")]};
        }};
    });
    t.mock.method(Scheme,"find",filter=>{
        assert.equal(filter.status,"active");
        assert.equal(filter.deletedAt,null);
        return {select:projection=>{
            assert.equal(projection,publicProjection);
            return {sort:order=>({lean:async()=>input.filter(row=>matches(row,filter)).sort((a,b)=>{
                for (const [key,direction] of Object.entries(order)) {
                    const diff = String(a[key]).localeCompare(String(b[key]));
                    if (diff) return diff * direction;
                }
                return 0;
            }).map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>key==="_id"||projection.split(" ").includes(key))))})};
        }};
    });
    t.mock.method(Bookmark,"find",filter=>{
        assert.equal(String(filter.userId),owner);
        return {select:()=>({lean:async()=>filter.schemeId.$in.includes(id(3))?[{schemeId:id(3)}]:[]})};
    });
}
async function request(query = {}) {
    const res = {code:200,status(code){this.code=code;return this;},json(body){return {code:this.code,...body};}};
    return getRecommendations({query,user:{_id:owner,role:"Admin"}},res);
}

test("owner scoped API filters hidden schemes, orders outcomes and batches page bookmarks", async t => {
    fixtures(t);
    const answer = await request({limit:"2"});
    assert.deepEqual(answer.pagination,{page:1,limit:2,total:4,totalPages:2});
    assert.deepEqual(answer.schemes.map(s=>[s._id,s.bookmarked]),[[id(3),true],[id(4),false]]);
    assert.ok(answer.schemes.every(s=>s.verifiedBy===undefined));
    assert.equal(Bookmark.find.mock.callCount(),1);
    assert.deepEqual((await request({limit:"2",page:"2"})).schemes.map(s=>s._id),[id(2),id(5)]);
    assert.deepEqual((await request({sort:"name",order:"desc",limit:"2"})).schemes.map(s=>s._id),[id(5),id(4)]);
});

test("search and directory filters compose with outcome before pagination and totals", async t => {
    fixtures(t);
    const filters = {search:"EsT",category:"other",governmentLevel:"central",state:"IN-TS",limit:"1"};
    const matches = await request({...filters,outcome:"potential_match",page:"2"});
    assert.deepEqual(matches.pagination,{page:2,limit:1,total:2,totalPages:2});
    assert.equal(matches.schemes[0]._id,id(4));
    assert.equal((await request({...filters,outcome:"criteria_not_met"})).schemes[0]._id,id(5));
    assert.equal((await request({...filters,state:"IN-AP",outcome:"criteria_not_met"})).pagination.total,0);
    assert.equal((await request({...filters,search:".*"})).pagination.total,0);
});

test("empty results, invalid inputs and sanitized failure", async t => {
    fixtures(t,[]);
    const answer = await request();
    assert.deepEqual(answer.pagination,{page:1,limit:20,total:0,totalPages:1});
    assert.deepEqual(answer.schemes,[]);
    assert.equal(Bookmark.find.mock.callCount(),0);
    for (const query of [{userId:id(2)},{outcome:["potential_match"]},{outcome:"active"},{sort:"savedAt"},
        {order:"-1"},{page:"0"},{limit:"1.5"},{state:"Telangana"},{category:"unknown"},
        {governmentLevel:"other"},{search:{$ne:null}},{search:"a".repeat(121)}]) {
        assert.equal((await request(query)).code,400);
    }
    t.mock.method(Scheme,"find",()=>{throw Error("private storage details");});
    assert.deepEqual(await request(),{code:500,success:false,message:"Could not process scheme request"});
    t.mock.method(User,"findOne",()=>({setOptions:()=>({select:()=>({lean:async()=>null})})}));
    assert.equal((await request()).code,401);
});

test("the recommendations route rejects unauthenticated requests", async () => {
    const status = await new Promise((resolve,reject)=>router(
        {method:"GET",url:"/recommendations",headers:{}},
        {status:code=>({json:()=>resolve(code)})},reject));
    assert.equal(status,401);
});
