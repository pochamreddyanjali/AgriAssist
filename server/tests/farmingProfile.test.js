const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const router = require("../routes/authRoutes");

const id = "a".repeat(24);
const other = "b".repeat(24);
function request(method, body, token, url = "/farming-profile") {
    return new Promise((resolve, reject) => {
        const res = {
            code: 200,
            set() { return this; },
            status(code) { this.code = code; return this; },
            json(data) { resolve({code: this.code, data}); },
        };
        router({method, url, body, headers: token ? {authorization: "Bearer " + token} : {}}, res,
            error => error ? reject(error) : resolve({code: 404}));
    });
}
function fixture(t) {
    t.mock.method(jwt, "verify", token => {
        if (token !== "fixture") throw Error();
        return {id, exp: 10};
    });
    t.mock.method(User, "findById", owner => {
        assert.equal(owner, id);
        return {select(projection) {
            assert.doesNotMatch(projection, /farmingProfile|password/);
            return {lean: async () => ({_id: id, role: "Admin", isVerified: true})};
        }};
    });
    const stored = {};
    const select = projection => {
        assert.equal(projection, "farmingProfile -_id");
        return {lean: async () => ({farmingProfile: {...stored, extra: "private"}})};
    };
    t.mock.method(User, "findOne", filter => {
        assert.equal(filter._id, id);
        return {setOptions: () => ({select})};
    });
    t.mock.method(User, "findOneAndUpdate", (filter, update, options) => {
        assert.equal(filter._id, id);
        assert.equal(options.runValidators, true);
        assert.equal(options.new, true);
        for (const [path, value] of Object.entries(update.$set || {})) stored[path.split(".")[1]] = value;
        for (const path of Object.keys(update.$unset || {})) delete stored[path.split(".")[1]];
        return {select};
    });
}
const get = () => request("GET", undefined, "fixture");
const patch = body => request("PATCH", body, "fixture");

test("existing accounts need no farming profile, and model validates optional fields", async () => {
    const account = new User({name: "Fixture", email: "sample@example.test", password: "fixture"});
    await account.validate();
    assert.equal(account.farmingProfile, undefined);
    account.farmingProfile = {stateId: "IN-TS", totalLandholdingHectares: 0, landOwnership: "both"};
    await account.validate();
    assert.equal(account.farmingProfile._id, undefined);
    account.farmingProfile.totalLandholdingHectares = Infinity;
    await assert.rejects(account.validate());
});

test("own profile reads, field-level updates, conversions and independent clearing", async t => {
    fixture(t);
    assert.deepEqual((await get()).data.farmingProfile, {});
    assert.deepEqual((await patch({stateId:"IN-TS"})).data.farmingProfile, {stateId:"IN-TS"});
    for (const [amount, unit, expected] of [[2,"Hectare",2],[2,"Acre",0.80937128448],[2,"Cent",0.0080937128448],[0,"Hectare",0]]) {
        const {data} = await patch({landholding:{amount,unit}});
        assert.deepEqual(data.farmingProfile,{stateId:"IN-TS",totalLandholdingHectares:expected});
    }
    for (const landOwnership of ["owner","tenant","both"]) {
        assert.equal((await patch({landOwnership})).data.farmingProfile.landOwnership,landOwnership);
    }
    assert.deepEqual((await patch({stateId:null,landOwnership:null})).data.farmingProfile,{totalLandholdingHectares:0});
    assert.deepEqual((await patch({landholding:null})).data.farmingProfile,{});
});

test("rejects malformed inputs and attempts to overwrite identity or account fields", async t => {
    fixture(t);
    for (const body of [
        null, [], {stateId:"Telangana"}, {stateId:{$ne:null}}, {landOwnership:"no_requirement"},
        {landOwnership:"owner_or_tenant"}, {landOwnership:[]}, {$set:{role:"Admin"}},
        {userId:other}, {role:"Admin"}, {email:"fixture"}, {password:"fixture"},
        {isVerified:true}, {totalLandholdingHectares:1}, {"farmingProfile.stateId":"IN-TS"},
        ...[-1,Infinity,NaN,Number("1e309"),"2",true,null].map(amount=>({landholding:{amount,unit:"Hectare"}})),
        {landholding:{amount:1,unit:"toString"}}, {landholding:{amount:1,unit:"Acre",$set:{}}},
        {landholding:{amount:1,unit:{$ne:null}}}, {landholding:{amount:Number.MIN_VALUE,unit:"Cent"}},
    ]) assert.equal((await patch(body)).code,400);
    assert.equal(User.findOneAndUpdate.mock.callCount(),0);
});

test("requires Bearer authentication and handles disappearing or unavailable accounts", async t => {
    fixture(t);
    for (const method of ["GET","PATCH"]) {
        assert.equal((await request(method,{})).code,401);
        assert.equal((await request(method,{},"invalid")).code,401);
    }
    assert.equal((await request("GET",undefined,"fixture","/farming-profile/"+other)).code,404);
    User.findOne.mock.mockImplementation(()=>({setOptions:()=>({select:()=>({lean:async()=>null})})}));
    assert.equal((await get()).code,401);
    User.findOne.mock.mockImplementation(()=>{throw Error("private database details");});
    assert.deepEqual((await get()).data,{success:false,message:"Farming profile temporarily unavailable."});
});

test("login and account profile exclude farming details, including JWT claims", async t => {
    fixture(t);
    t.mock.method(User,"findOne",async()=>({_id:id,name:"Fixture",role:"Farmer",isVerified:true,
        email:"fixture@example.test",password:"fixture",farmingProfile:{stateId:"IN-TS"},get:()=>undefined}));
    t.mock.method(bcrypt,"compare",async()=>true);
    t.mock.method(jwt,"sign",claims=>{
        assert.equal(claims.farmingProfile,undefined);
        return "fixture";
    });
    const login = await request("POST",{email:"fixture@example.test",password:"fixture"},undefined,"/login");
    assert.equal(login.code,200);
    assert.equal(login.data.user.farmingProfile,undefined);
    assert.equal((await request("GET",undefined,"fixture","/profile")).data.user.farmingProfile,undefined);
});
