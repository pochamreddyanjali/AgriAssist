# AgriAssist Government Schemes

The module is an authenticated information catalog for Indian farmers. It stores scheme information and links to external application portals. It does not collect application information or fetch any submitted URLs. GS 2 supplies five unverified reference records for later review.

## Schema

| Fields | Rules |
| --- | --- |
| `name`, `slug`, `description` | Required. The slug is unique across all records, including soft-deleted records. Use lowercase letters, digits and single hyphens between words. |
| `shortName`, `shortDescription`, `department`, `helpline` | Optional text. |
| `governmentLevel`, `applicableStates` | `central` or `state`. A central scheme with `[]` is nationwide. A nonempty list limits either level to the listed jurisdictions. State schemes require at least one jurisdiction. Use the identifiers returned by the states endpoint, such as `IN-TS` for Telangana. |
| `category` | Required category identifier from the table below. |
| `benefits`, `eligibility`, `requiredDocuments`, `applicationProcess` | Lists of text. Application steps stay in the supplied order. |
| `officialWebsite`, `applicationUrl`, `sourceUrls` | The website is required. The application portal is optional. Use HTTP or HTTPS links without credentials and prefer HTTPS. Publication requires at least one source on a `.gov.in` or `.nic.in` host. |
| `applicationStartDate`, `applicationDeadline` | Optional. The deadline cannot precede the start. Admin input accepts `YYYY-MM-DD` in India Standard Time or an ISO timestamp with a timezone. A date-only start means the start of that day and a date-only deadline means the end of that day. Responses serialize dates as UTC timestamps. |
| `eligibilityRules` | Optional. Supported keys are `applicableStates`, `applicableCrops`, `minLandholdingHectares`, `maxLandholdingHectares`, `farmerCategories`, and `landOwnership`. Numeric bounds are nonnegative and ordered. Ownership accepts `owner`, `tenant`, `owner_or_tenant`, or `no_requirement`. Omitted criteria remain unknown. |
| `status`, `publishedAt`, `lastVerifiedAt`, `verifiedBy` | Status is `unverified` by default and can also be `active`, `inactive`, or `expired`. The timestamps and verifier record an explicit publication action. |
| `createdBy`, `updatedBy`, `deletedAt`, `createdAt`, `updatedAt` | Administrator references, soft-deletion timestamp and Mongoose timestamps. |

| Category identifier | Label |
| --- | --- |
| `income_support` | Income support |
| `crop_insurance` | Crop insurance |
| `agricultural_credit` | Agricultural credit |
| `subsidy` | Subsidy |
| `irrigation` | Irrigation |
| `equipment_machinery` | Equipment and machinery |
| `soil_health` | Soil health |
| `renewable_energy` | Renewable energy |
| `training_development` | Training and development |
| `other` | Other |

## Farmer API

All routes use the existing `Authorization: Bearer <token>` header. All successful responses include `success: true`.

| Method and path | Response fields |
| --- | --- |
| `GET /api/schemes` | `schemes` and `pagination` with `page`, `limit`, `total` and `totalPages` |
| `GET /api/schemes/categories` | `categories` as `{ id, label }` entries |
| `GET /api/schemes/states` | `states` as `{ id, label }` entries for all 36 jurisdictions |
| `GET /api/schemes/summary` | `summary` with `total`, `byCategory` and `byGovernmentLevel`. Includes zero counts and accepts the same filters as the list. |
| `GET /api/schemes/:id` | `scheme` for a valid, published MongoDB ObjectId |

List and summary filters are `search`, `category`, `governmentLevel` and `state`. A state selection includes nationwide central schemes and central or state schemes that list that jurisdiction. Farmer list and summary and admin list match the trimmed search string as one literal, case-insensitive substring anywhere in name, short name or description, starting at one character. Internal spaces and punctuation are literal. Blank input removes the search restriction. The limit is 120 characters after trimming. Both pages retain their 300 ms debounce and request cancellation.

List defaults to `page=1&limit=20&sort=name&order=asc`. Limit is capped at 100. Sort fields are `name`, `publishedAt`, `updatedAt` and `applicationDeadline`. An ObjectId tie-break keeps ordering stable for equal values. Missing deadlines sort first in ascending order. Empty results return an empty list with `total: 0` and `totalPages: 1`.

List, summary and detail expose only active, non-deleted schemes. Administrator IDs and deletion metadata are excluded. Active status means the catalog entry was published. It does not imply that applications are open, even when the deadline is absent. The listing remains visible after an application deadline until its catalog status changes.

Errors use `{ success: false, message }`. Invalid IDs or parameters return `400`. A valid but missing or unpublished scheme ID returns `404`.

## Management and verification

The administrative controller implements list, detail, create, partial update, verify and publish, status change, and soft delete. Admin list and detail include deleted records for review. Updates merge supplied eligibility-rule keys. Pass `null` to clear the rules, dates, or optional scalar fields, and `[]` to clear list fields.

Creation starts as `unverified`. The explicit verify action records the authenticated administrator and time and publishes the scheme. Any content change clears verification and publication metadata and returns the record to `unverified`. Changing status alone cannot move an unverified record directly to `active`. Unchanged, previously verified records may be returned to `active` from `inactive` or `expired`. Soft-deleted records are excluded from mutations. Duplicate slugs and concurrent write conflicts return `409`.

The official-source hostname check is a validation safeguard. The administrator still needs to review the supplied sources, confirm their relevance, and verify the scheme content. No verification dates or source records are populated automatically.

GS 5.1 mounts the following routes behind shared administrator authorization.

| Admin route | Request and response |
| --- | --- |
| `GET /api/admin/schemes` | Same list parameters and response as the farmer list, with an optional `status` filter and full scheme records. |
| `GET /api/admin/schemes/:id` | Returns the full `scheme` record. |
| `POST /api/admin/schemes` | Accepts the schema's content fields and returns `201` with `scheme`. Status and audit fields are server-managed. |
| `PUT /api/admin/schemes/:id` | Accepts a partial object of content fields and returns the updated `scheme`. |
| `PATCH /api/admin/schemes/:id/status` | Accepts `{ status }` and returns the updated `scheme`. |
| `PATCH /api/admin/schemes/:id/verify` | No body required. Verifies and publishes, then returns the updated `scheme`. |
| `DELETE /api/admin/schemes/:id` | No body required. Returns the soft-deleted `scheme`. |

## MongoDB indexes and verification

The model declares a unique slug index, a text index over the three search fields, and compound indexes starting with `deletedAt` and `status`. The compound indexes cover name ordering, level and state applicability, category, and sorting by deadline, update time and publication time. Substring search does not use the text index. Unanchored case-insensitive regex may scan every candidate for listing, counting and summary aggregation, especially for single characters. Other indexed filters may narrow the scan. Pagination limits returned records but cannot bound scan cost. For larger catalogs, measure query plans and consider an indexed n-gram search with equivalent visibility and filtering semantics.

Automated checks use synthetic documents and stub database methods. Live MongoDB execution plans, index creation and HTTP integration have not been verified.

## GS 2 manual import

From `server`, run `node scripts/seedGovernmentSchemes.js --dry-run` to validate the JSON, normalized slug format, uniqueness, schema and source hosts offline. Omitting flags also validates offline. No URLs are fetched.

For manual import, supply `MONGO_URI` through the process environment for the intended database and run `node scripts/seedGovernmentSchemes.js --apply`. The script reads no configuration files for credentials. After validation it ensures a unique slug index, skips existing slugs including soft-deleted records, and inserts missing records individually. Index creation requires permission and unique existing slugs. Failures return a nonzero exit code and may leave successful inserts in place. Retry with the same slugs after resolving the failure.

PM-KISAN, PMFBY and KCC use the central empty state list. PMFBY coverage depends on notifications for crops, locations and seasons. Rythu Bharosa and Rythu Bima use Telangana (`IN-TS`). Rythu Bima provides life insurance and uses `other`. KCC and Rythu Bima use the supplied official references in the required website field. Application availability, amounts, detailed eligibility, documents, dates and application links remain unknown. All imports remain hidden from farmer reads pending GS 1 verification and publication.

## GS 5.1 account authorization

Public OTP registration assigns `Farmer` at both steps. Profile is read-only. For each protected request, `protect` checks the signed expiring Bearer token and loads the current account with a password-free projection. A missing, deleted or explicitly unverified account receives 401. Administrators require persisted verification. A failed account lookup returns 503. The shared guard returns 403 for an authenticated farmer. Claims, headers and request bodies cannot assign roles. To reuse the guard in a dedicated router, register both before declaring any handlers.

```js
const protect = require("../middleware/authMiddleware");
const requireAdmin = require("../middleware/adminMiddleware");
router.use(protect, requireAdmin);
```

Login routes Admin to `/admin/dashboard` and Farmer to `/dashboard`. The nested guard and farmer dashboard link consult `GET /api/auth/profile` on mount, token change and window focus. Role changes take effect at the next API request. Logout clears local session and notification state. Existing seven-day tokens have no individual server-side logout revocation. GS 5.2 links the management card to the guarded directory at /admin/government-schemes. Source review remains a human responsibility.

## Manual administrator provisioning

Use a trusted local PowerShell 7 terminal in `server` with `MONGO_URI` supplied securely via the process environment for the intended database. Confirm the operator and email owner independently before creating the verified account. Use a new email and a unique password of at least 15 characters and at most 72 UTF-8 bytes. Avoid terminals with transcription or debugging enabled.

```powershell
$env:ADMIN_NAME = Read-Host 'Administrator name'
$env:ADMIN_EMAIL = Read-Host 'Administrator email'
try {
    Read-Host 'New password' -MaskInput | node scripts/createAdmin.js --create
    if ($LASTEXITCODE -ne 0) { throw 'Provisioning failed' }
} finally {
    Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL
}
```

The masked input passes through stdin and exists briefly in process memory. The script validates the account, hashes with bcrypt (cost 10), ensures the unique email index, rejects existing accounts and closes the connection. Index creation requires permission. There is no promotion or public admin registration workflow. Provisioning does not touch schemes.

## GS 5.2 directory

The total and filtered counts include soft-deleted records, which remain review-only. Status counts would include deleted records and require extra queries, so the dashboard omits them. Use the recorded status filter for matching totals.

Review changes before confirming a save. Updates send changed fields only, preserving untouched timestamps. Changed dates use IST calendar boundaries. To publish, review sources and missing details, acknowledge human review and confirm. Returning inactive or expired records to publication also uses verification. Status changes and soft deletion require confirmation. There is no restore action.

The UI supplies the optional expectedVersion query parameter on existing record mutations using the detail response __v. A mismatch returns 409 before any change. Reload and review again. Existing clients without the parameter retain GS 1 behavior. Mongoose optimistic concurrency still protects the save itself.

## GS 4.1 scheme bookmarks

SchemeBookmark stores required User and GovernmentScheme references plus creation and update timestamps. Provision the unique (userId, schemeId) and retrieval (userId, createdAt descending, _id descending) indexes before enabling writes, especially when automatic indexing is disabled. The unique index enforces concurrent duplicate prevention. Saves upsert the authenticated pair and confirm the pair exists on a duplicate-key race. Repeated saves preserve creation time.

| Bearer endpoint | Behavior |
| --- | --- |
| GET /api/schemes/bookmarks | Public scheme fields plus savedAt and bookmarked, filtered pagination, unfiltered visibleTotal and generic hasUnavailable boolean. |
| POST /api/schemes/:id/bookmark | Save a visible scheme, returning bookmarked=true. Missing or hidden targets return 404. |
| DELETE /api/schemes/:id/bookmark | Remove the caller's relationship even if hidden or already removed, returning bookmarked=false. |

No request body is needed. Invalid IDs produce 400. Authentication is mandatory even for administrators. The farmer directory and detail add bookmarked via one owner-scoped batch lookup. No bookmark IDs or user references are returned. Private responses disable caching.

The saved directory joins the caller's relationships to active, non-deleted schemes before filtering, sorting and pagination. It supports existing directory parameters and savedAt ordering (default descending with scheme ID tie-breaker). Page size defaults to 20, capped at 100. Hidden or missing targets contribute only to a generic notice. Their relationships persist and reappear on republication. Removal by known ID remains possible via API.

The join and exact counts process the user's saved set, even for one page. The visibility check and upsert are separate operations, so concurrent withdrawal can leave a hidden relationship. Reads always reapply publication rules. Other tabs and publication changes require a fresh read. Tests simulate races and aggregation offline.

For manual testing, save a published scheme from a card, check details and saved count, refresh and sign back in. Switch accounts to check isolation. Search within Saved, remove from details and check the empty state. Use isolated disposable fixtures for withdrawal, republication and multiple pages.

## GS 4.2.2 farming profile

The optional User.farmingProfile subdocument has no ID or fabricated defaults. It stores stateId from the existing scheme state options, totalLandholdingHectares as a finite non-negative number, and landOwnership as owner, tenant or both. Existing accounts need no migration.

GET and PATCH /api/auth/farming-profile require the existing Bearer token and scope access to the authenticated account. Responses are private and use Cache-Control no-store. Login, JWTs and the general account profile exclude these answers. The Government Schemes dialog loads answers on open and keeps them in memory.

Example PATCH body

```json
{"stateId":"IN-TS","landholding":{"amount":1,"unit":"Acre"},"landOwnership":"tenant"}
```

Both endpoints return the confirmed normalized profile.

```json
{"success":true,"farmingProfile":{"stateId":"IN-TS","totalLandholdingHectares":0.40468564224,"landOwnership":"tenant"}}
```

Omitted fields retain their values. Set any request field to null to clear it. Zero is valid. An empty profile returns farmingProfile as an empty object. Unknown keys and malformed values return 400. Unauthenticated or vanished accounts return 401. Storage failures return a generic 503.

The server multiplies numeric inputs by 1 for Hectare, 0.40468564224 for Acre, and 0.0040468564224 for Cent without extra rounding. It rejects negative, non-finite, unsupported and unrepresentable inputs. Field-level changes use atomic updates.

The profile is self-declared. Cultivated crop area cannot establish total agricultural landholding. A generic total cannot establish family-owned or tenure-specific landholding. A single selected state covers one agricultural location and may omit other states in multi-state operations. Farmer categories are deferred. The rule-based recommendation API and Recommended for You view are implemented. Consult official sources to establish scheme eligibility.

## GS 4.2.3.1 recommendations

GET /api/schemes/recommendations uses the existing Bearer authentication and private, no-store caching policy. It reads only the authenticated account's three farming profile fields and active crop names, stages and statuses. It shares the farmer publication filter and public projection, so only active, non-deleted schemes can appear, including for admins. It performs one batched bookmark lookup for the returned page. It makes no writes.

The endpoint accepts search, state, category, governmentLevel, sort, order, page and limit under the list contract above. The state query is a browsing filter on catalog geography. Evaluation always uses the authenticated farmer's declared state. The optional outcome query accepts potential_match, more_information_needed or criteria_not_met. Each returned scheme includes bookmarked and a recommendation object with outcome, criteria, missingFarmerInformation, missingSchemeInformation and unresolvedCriteria. Each criterion has a key, status and explanation, and may have an issue of farmer, scheme, ambiguous or unsupported. Criterion statuses are matched, not_matched, unknown and not_applicable. The response contains success, schemes, a guidance notice and pagination with page, limit, total and totalPages.

The evaluator applies catalog and nested state restrictions together. A known mandatory failure takes precedence. An unresolved recorded criterion or insufficient structured evidence yields more_information_needed. A potential_match requires substantive affirmative evidence and resolution of all recorded applicable criteria. Nationwide scope, empty rules and an explicit no_requirement provide no affirmative evidence on their own. Omitted optional rules do not invent mandatory conditions. Missing farmer information describes answers or crop records the user can supply. Scheme gaps and ambiguous or unsupported comparisons are separate so the client can direct farmers to official information.

Crop names use Unicode NFKC, trimming, collapsed internal whitespace and case-insensitive whole-name equality. Duplicate names contribute once. Sowing through maturity can support a crop match. Planned crops and land preparation require confirmation of current cultivation. A missing crop match is inconclusive because records can be incomplete. Ownership compares the declared relationship, including both for a simple owner or tenant rule. Category rules remain unsupported. Legal prose does not feed the evaluator.

The current schema does not encode the landholding basis. Every recorded min or max is unresolved for the generic self-declared total, including zero, exact threshold values and mixed tenure. The evaluator preserves zero as a supplied value and treats invalid historical numbers as unavailable. Inclusive threshold comparisons need an explicit compatible definition in a future schema. Recommendations are informational and do not establish official eligibility or current application availability.

Default order is potential matches, unresolved schemes, then known nonmatches, with name ascending and ID ascending within each group. An explicit sort or order takes precedence and uses the same direction for the ID tie-breaker. Outcomes are evaluated and filtered before totals and page slicing. The server reads and evaluates the full matching published candidate set on each request. CPU and memory grow with the candidate set and active crop inventory. This is intended for the small current catalog and has no silent processing cutoff.

If the live PM-KISAN record has nationwide coverage and lacks structured eligibility rules, it returns more_information_needed with a scheme-information gap. If reviewed rules are present, they determine the outcome using the same conservative logic. No live record inspection is needed for this contract.

## GS 4.2.3.2 Recommended for You

Government Schemes offers All Schemes, Saved Schemes and Recommended for You on the same page. The recommended view uses GET /api/schemes/recommendations and GET /api/auth/farming-profile with the active Bearer session. The global publication summary stays separate from the filtered recommendation total.

Search retains its 300 ms debounce. Switching directories preserves shared search, state, category and government level filters and resets page, sort and outcome. Recommendations default to server priority until a supported sort is selected. Outcome filtering and pagination run on the server. Superseded reads are cancelled, and a session change clears private view state.

The page displays the server's Potential Match, More Information Needed and Criteria Not Met outcomes. All recorded failures remain visible. Additional reasons can be expanded. Missing profile answers can open the existing profile dialog. Missing scheme information and unresolved comparisons point to official guidance, and crop gaps can link to Crop Management. A potential match is informational. Confirm official eligibility and current application availability with the scheme authority.

The overview shows self-declared answers, hectares including zero, and Not provided for missing values. A confirmed profile save refreshes the overview and recommendation results, returning to page one with the same filters. Failed saves retain the form and prior results. Reopening the recommended view or choosing Refresh recommendations fetches a fresh evaluation after crop edits. All views use the same bookmark operations and saved count.

For manual testing, compare the three views, try each outcome filter and switch between default priority and an explicit sort. Save and clear profile values, check the refresh and save a bookmark from a recommendation before checking Saved Schemes. After editing crops, return to Recommendations or use Refresh recommendations. Verify keyboard focus, expandable reasons and mobile layout. Use signed-out or isolated test sessions for expiry, error and account-switch checks. If PM-KISAN has insufficient structured rules, More Information Needed is expected.

## GS 6 audit and GS 6.1 follow-up

The GS 6 audit found the module ready for development-phase closure with documented limitations. GS 6.1 aligns admin input and frontend rendering with backend link validation. Scheme links require absolute HTTP or HTTPS with a valid dotted hostname and no embedded credentials. Verification additionally requires a source whose hostname ends in .gov.in or .nic.in. Older malformed links may be hidden in the UI and can prevent future saves until an administrator corrects them.

PM-KISAN is published in the current deployment according to project status. The remaining four schemes are unverified and their publication is deferred. The checked-in seed records retain their initial unverified status. Production index provisioning, deployment configuration and live browser and database checks remain outside the isolated audit. Confirm the unique scheme slug and bookmark indexes, intended CORS settings and deployment smoke checks before production sign-off.
