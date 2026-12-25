import test from "node:test";
import assert from "node:assert/strict";
import {destination, profileAccess} from "./adminAccess.js";

test("only exact Admin login lands on admin dashboard", () => {
  assert.equal(destination({role:"Admin"}),"/admin/dashboard");
  for (const role of ["Farmer","admin",undefined]) assert.equal(destination({role}),"/dashboard");
});
test("only successful current verified admin profile allows protected content", () => {
  const user = {_id:"fixture",role:"Admin",isVerified:true};
  assert.equal(profileAccess({success:true,user}), "allowed");
  for (const patch of [{role:"Farmer",isAdmin:true},{isVerified:false},{deletedAt:"fixture"},{_id:null}])
    assert.notEqual(profileAccess({success:true,user:{...user,...patch}}),"allowed");
  assert.equal(profileAccess({user}), "error");
});
