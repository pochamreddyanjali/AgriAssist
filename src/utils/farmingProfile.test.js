import test from "node:test";
import assert from "node:assert/strict";
import {profileForm, profilePatch} from "./farmingProfile.js";

test("empty profile and explicit zero initialize differently", () => {
  assert.equal(profileForm().amount, "");
  assert.equal(profileForm({totalLandholdingHectares:0}).amount, "0");
  assert.equal(profileForm().unit, "Hectare");
});

test("untouched area precision and account fields stay out of partial patches", () => {
  const original = profileForm({totalLandholdingHectares:0.40468564224});
  assert.deepEqual(profilePatch({...original,stateId:"IN-TS",role:"Admin",userId:"other"},original),{stateId:"IN-TS"});
  assert.deepEqual(profilePatch(original,original),{});
});

test("area unit, zero and ownership can be submitted and cleared independently", () => {
  const original = profileForm();
  for (const unit of ["Hectare","Acre","Cent"]) {
    assert.deepEqual(profilePatch({...original,amount:"0",unit},original),{landholding:{amount:0,unit}});
  }
  for (const landOwnership of ["owner","tenant","both"]) {
    assert.deepEqual(profilePatch({...original,landOwnership},original),{landOwnership});
  }
  const saved = profileForm({totalLandholdingHectares:0,stateId:"IN-TS",landOwnership:"both"});
  assert.deepEqual(profilePatch(original,saved),{stateId:null,landOwnership:null,landholding:null});
});

test("malformed or overflowing amount and invalid unit are rejected", () => {
  const original = profileForm();
  for (const amount of ["-1","Infinity","NaN","0x10","1e400","1e-999","2x"]) {
    assert.throws(()=>profilePatch({...original,amount},original));
  }
  assert.throws(()=>profilePatch({...original,amount:"2",unit:"Square feet"},original));
  assert.deepEqual(profilePatch({...original,amount:"1e-7"},original),{landholding:{amount:1e-7,unit:"Hectare"}});
});
