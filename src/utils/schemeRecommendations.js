export const outcomeLabels = {
  potential_match: 'Potential Match',
  more_information_needed: 'More Information Needed',
  criteria_not_met: 'Criteria Not Met',
};

export const criterionLabels = {
  matched: 'Matched',
  not_matched: 'Criterion not met',
  unknown: 'Unresolved',
  not_applicable: 'Not applicable',
};

const stateCriteria = ['catalogGeography', 'applicableStates'];
const strings = value => Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];

export function recommendationView(value) {
  const outcome = typeof value?.outcome === 'string' && Object.hasOwn(outcomeLabels, value.outcome)
    ? value.outcome : null;
  const criteria = Array.isArray(value?.criteria) ? value.criteria.filter(item =>
    typeof item?.explanation === 'string' && item.explanation.trim() &&
    typeof item.status === 'string' && Object.hasOwn(criterionLabels, item.status)
  ) : [];
  const failures = criteria.filter(item => item.status === 'not_matched');
  const summary = failures.length ? failures : criteria.filter(item => item.status !== 'not_applicable').slice(0, 1);
  const farmer = strings(value?.missingFarmerInformation);
  return {
    outcome,
    label: outcomeLabels[outcome] ?? 'Recommendation unavailable',
    summary,
    details: criteria.filter(item => !summary.includes(item)),
    profileMissing: farmer.some(key => stateCriteria.includes(key) || key === 'landOwnership'),
    cropMissing: farmer.includes('applicableCrops'),
    otherFarmerMissing: farmer.some(key => !stateCriteria.includes(key) && !['landOwnership', 'applicableCrops'].includes(key)),
    schemeMissing: strings(value?.missingSchemeInformation).length > 0,
    unresolved: strings(value?.unresolvedCriteria).length > 0,
  };
}

export function profileOverview(profile, states) {
  const state = states.find(option => option.id === profile.stateId)?.label;
  const ownership = new Map([['owner', 'Owns agricultural land'], ['tenant', 'Cultivates rented or leased land'], ['both', 'Owns and leases agricultural land']]).get(profile.landOwnership);
  const hectares = Number.isFinite(profile.totalLandholdingHectares) && profile.totalLandholdingHectares >= 0
    ? profile.totalLandholdingHectares + ' ha' : null;
  return {
    empty: !state && !ownership && hectares === null,
    fields: [
      ['Agricultural state', state ?? 'Not provided'],
      ['Total agricultural landholding', hectares ?? 'Not provided'],
      ['Land ownership', ownership ?? 'Not provided'],
    ],
  };
}

export function validSchemePage(data, page, limit) {
  const p = data?.pagination;
  return Array.isArray(data?.schemes) && p?.page === page && p.limit === limit &&
    Number.isSafeInteger(p.total) && p.total >= 0 &&
    p.totalPages === Math.max(1, Math.ceil(p.total / limit)) &&
    data.schemes.length === Math.min(limit, Math.max(0, p.total - (page - 1) * limit)) &&
    data.schemes.every(scheme => typeof scheme?._id === 'string' && typeof scheme.name === 'string');
}

export const afterProfileSave = filters => ({...filters, page: 1});

