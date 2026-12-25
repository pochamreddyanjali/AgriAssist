const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Otp = require("../models/Otp");
const router = require("../routes/governmentSchemeAdminRoutes");
const handlers = require("../controllers/governmentSchemeAdminController");
const auth = require("../controllers/authController");
const profile = require("../routes/authRoutes");
const id = "a".repeat(24);
const admin = {_id:id,role:"Admin",isVerified:true};
const invoke = (run, req) => new Promise((resolve,reject)=>{
    const res = {statusCode:200,status(n){this.statusCode=n;return this;},json(body){resolve({body,code:this.statusCode});}};
    Promise.resolve(run(req,res,e=>e?reject(e):resolve({code:404}))).catch(reject);
});
const operations = [
    ["GET","/","adminListSchemes"],["GET","/:id","adminGetScheme"],["POST","/","createScheme"],
    ["PUT","/:id","updateScheme"],["PATCH","/:id/status","changeSchemeStatus"],
    ["PATCH","/:id/verify","verifyScheme"],["DELETE","/:id","deleteScheme"],
];
for(const [method,path,handler] of operations) {
    test(method+" "+path+" checks current identity before dispatch",async t=>{
        const previous=process.env.JWT_SECRET;
        const secret=require("node:crypto").randomBytes(32).toString("hex");
        process.env.JWT_SECRET=secret;
        t.after(()=>{if(previous===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previous;});
        const sign=(role,expiresIn=60)=>"Bearer "+jwt.sign({id,role},secret,{expiresIn});
        let account=admin;
        t.mock.method(User,"findById",key=>{
            assert.equal(key,id);
            return {select:()=>({lean:async()=>account})};
        });
        const layer=router.stack.find(l=>l.route?.path===path&&l.route.methods[method.toLowerCase()]).route.stack[0];
        assert.equal(layer.handle,handlers[handler]);
        let calls=0;
        t.mock.method(layer,"handle",(req,res)=>{calls++;res.json({actor:req.user._id});});
        const request=authorization=>invoke(router,{url:path.replace(":id",id),method,headers:{authorization,role:"Admin"},body:{role:"Admin",isAdmin:true}});
        for(const token of [undefined,"Bearer malformed",sign("Admin",-1)]) assert.equal((await request(token)).code,401);
        const token=sign("Admin");
        for(account of [null,{...admin,deletedAt:new Date()},{...admin,isVerified:false},{...admin,isVerified:undefined}])
            assert.equal((await request(token)).code,401);
        account={...admin,role:"Farmer"};
        assert.equal((await request(token)).code,403);
        assert.equal(calls,0);
        account=admin;
        assert.equal((await request(sign("Farmer"))).body.actor,id);
        assert.equal(calls,1);
    });
}

test("public OTP completion always writes Farmer",async t=>{
    const record={name:"Fixture",email:"fixture@example.org",password:"fixture hash",role:"Admin",expiresAt:new Date(Date.now()+60000)};
    t.mock.method(Otp,"findOne",async()=>record);
    t.mock.method(Otp,"deleteOne",async()=>{});
    t.mock.method(User,"findOne",async()=>null);
    let saved;
    t.mock.method(User.prototype,"save",async function(){saved=this;});
    const result=await invoke(auth.verifyOTP,{body:{email:record.email,otp:"123456",role:"Admin",isAdmin:true}});
    assert.equal(result.code,201);
    assert.equal(saved.role,"Farmer");
    assert.ok(!JSON.stringify(result.body).includes(record.password));
});

test("operator inputs are rejected before account queries",async t=>{
    const lookup=t.mock.method(User,"findOne",()=>{throw Error();});
    const otp=t.mock.method(Otp,"findOne",()=>{throw Error();});
    const body={name:"Fixture",email:{$ne:null},password:"fixture",otp:"123456"};
    for(const handler of [auth.login,auth.sendOTP,auth.verifyOTP])assert.equal((await invoke(handler,{body})).code,400);
    assert.equal((await invoke(auth.verifyOTP,{body:{email:"test@example.org",otp:{$ne:null}}})).code,400);
    assert.equal(lookup.mock.callCount()+otp.mock.callCount(),0);
});

test("profile has no role mutation endpoint",async()=>{
    for(const method of ["PATCH","PUT","POST"])
        assert.equal((await invoke(profile,{method,url:"/profile",body:{role:"Admin"}})).code,404);
});
