import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,changeFilter,pageInRange} from './schemeCatalog.js';
import {directoryPath,tabFilters,savedCount,confirmation,currentSession} from './schemeBookmarks.js';
import {afterProfileSave,profileOverview,recommendationView,validSchemePage} from './schemeRecommendations.js';

test('three views reset page, preserve shared filters and select the appropriate endpoint', () => {
  const filters = {...defaults, page:4, state:'IN-TS', search:'k&c', outcome:'criteria_not_met'};
  for (const [view,path,sort] of [
    ['recommended','/recommendations',null],
    ['saved','/bookmarks','savedAt'],
    ['all','','name'],
  ]) {
    const [endpoint, query] = directoryPath(view,tabFilters(filters,view)).split('?');
    const params = new URLSearchParams(query);
    assert.equal(endpoint,path);
    assert.equal(params.get('page'),'1');
    assert.equal(params.get('search'),'k&c');
    assert.equal(params.get('state'),'IN-TS');
    assert.equal(params.get('sort'),sort);
    assert.equal(params.get('outcome'),null);
    if (view==='recommended') assert.equal(params.get('order'),null);
  }
});

test('valid outcomes and explicit sorts are sent only where supported', () => {
  for (const outcome of ['potential_match','more_information_needed','criteria_not_met','constructor',['potential_match']]) {
    const filters = {...defaults,sorting:'publishedAt desc',outcome};
    const params = view => new URLSearchParams(directoryPath(view,filters).split('?')[1]);
    assert.equal(params('recommended').get('outcome'),typeof outcome==='string'&&outcome!=='constructor'?outcome:null);
    assert.equal(params('recommended').get('sort'),'publishedAt');
    assert.equal(params('recommended').get('order'),'desc');
    assert.equal(params('all').get('outcome'),null);
    assert.equal(params('saved').get('outcome'),null);
  }
  assert.doesNotMatch(directoryPath('recommended',{...defaults,sorting:'savedAt desc'}),/sort=|order=/);
  assert.doesNotMatch(directoryPath('all',{...defaults,sorting:'savedAt desc'}),/savedAt/);
});

test('profile refresh and outcome changes reset only pagination and intended filters', () => {
  const filters = {...defaults, page:3, search:'rice', sorting:'', outcome:'potential_match'};
  assert.deepEqual(afterProfileSave(filters),{...filters,page:1});
  assert.deepEqual(changeFilter(filters,'outcome','criteria_not_met'),{...filters,page:1,outcome:'criteria_not_met'});
  assert.equal(pageInRange(6,2),2);
});

test('outcome labels use server results and every known failure stays in the summary', () => {
  for (const [outcome,label] of [
    ['potential_match','Potential Match'],['more_information_needed','More Information Needed'],['criteria_not_met','Criteria Not Met'],
  ]) assert.equal(recommendationView({outcome}).label,label);
  const match = {key:'crop',status:'matched',explanation:'Crop matches'};
  const fails = ['state','land'].map(key=>({key,status:'not_matched',explanation:'Criteria failed'}));
  const view = recommendationView({outcome:'criteria_not_met',criteria:[match,...fails]});
  assert.deepEqual(view.summary,fails);
  assert.deepEqual(view.details,[match]);
});

test('missing farmer inputs, crop records and scheme gaps have distinct actions', () => {
  const info = recommendationView({
    missingFarmerInformation:['applicableStates','applicableCrops'],
    missingSchemeInformation:['structuredEligibility'],
    unresolvedCriteria:['minLandholdingHectares','farmerCategories'],
  });
  assert.equal(info.profileMissing,true);
  assert.equal(info.cropMissing,true);
  assert.equal(info.schemeMissing,true);
  assert.equal(info.unresolved,true);
  const noProfileAction = recommendationView({missingFarmerInformation:['applicableCrops'],missingSchemeInformation:['structuredEligibility']});
  assert.equal(noProfileAction.profileMissing,false);
  assert.equal(noProfileAction.cropMissing,true);
});

test('profile overview distinguishes empty answers and zero hectares', () => {
  assert.deepEqual(profileOverview({},[]).fields.map(([,v])=>v),Array(3).fill('Not provided'));
  assert.equal(profileOverview({},[]).empty,true);
  const overview = profileOverview({stateId:'IN-TS',totalLandholdingHectares:0,landOwnership:'tenant'},[{id:'IN-TS',label:'Telangana'}]);
  assert.equal(overview.empty,false);
  assert.deepEqual(overview.fields.map(([,v])=>v),['Telangana','0 ha','Cultivates rented or leased land']);
});

test('unexpected recommendation and pagination payloads fail safely', () => {
  for (const value of [undefined,{outcome:'toString'},{outcome:['potential_match'],criteria:[null,{status:'matched'}]}]) {
    assert.equal(recommendationView(value).label,'Recommendation unavailable');
    assert.deepEqual(recommendationView(value).summary,[]);
  }
  const data = {schemes:[{_id:'fixture',name:'Fixture'}],pagination:{page:2,limit:12,total:13,totalPages:2}};
  assert.equal(validSchemePage(data,2,12),true);
  assert.equal(validSchemePage(data,1,12),false);
  assert.equal(validSchemePage({...data,schemes:[]},2,12),false);
  assert.equal(validSchemePage({schemes:[],pagination:{...data.pagination,page:3}},3,12),true);
});

test('bookmark confirmation is shared and private responses expire with the session', () => {
  assert.equal(confirmation({success:true,bookmarked:true},false),'Scheme saved.');
  assert.equal(savedCount({visibleTotal:2}),2);
  assert.equal(currentSession('old','new',{aborted:false}),false);
  assert.equal(currentSession('old','old',{aborted:true}),false);
});
