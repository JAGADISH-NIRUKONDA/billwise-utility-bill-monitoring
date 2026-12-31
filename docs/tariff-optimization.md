# Tariff optimization

BillWise compares a user's electricity, water or gas plans using a single usage profile. The dashboard shows a monthly ranking, the next twelve monthly estimates, a historical price comparison, budget impact and potential savings. The service does not switch providers or charge the user.

## Setup and workflow

1. Use the existing MongoDB, API and web setup. Configure `MONGODB_URI`, `JWT_SECRET` (at least 16 characters) and `CORS_ORIGIN` for the API. In production, set `VITE_API_BASE_URL` to the API origin when building the web app. The development proxy defaults to port 4000.
2. From `apps/api`, run `npx tsx src/migrations/124-tariff-optimization.ts` with the intended database configured. This creates the tariff collections and indexes and ensures the existing alert and notification indexes exist. It does not seed plans, edit user records or remove indexes.
3. From the repository root, run `npm run dev:api` and `npm run dev:web` in separate terminals.
4. Open **Tariff Optimization**. Unlock with an active database account and its password. The surrounding demo login only selects the dashboard. It cannot authorize access to records. The verified session is kept in memory and also authorizes the notification bell and center. Lock or log out to clear it.
5. Choose a utility, unit, currency and billing month. Enter published provider rates under **Add plan**. A matching utility account may supply a rate to copy. Confirm the unit, fixed fee and tax before saving. Add alternatives in the same currency and unit.
6. Select the current plan, optionally enter a monthly limit, then save the preference. Use **Revision history** to add a future price change. Select a usage source and choose **Compare plans**.
7. Select rows to inspect their charge breakdown and projection. Saving recalculates from the selected inputs on the server. Open the saved report to see its original results or download JSON. History spans all billing months for the selected utility, unit and currency.

## Architecture and storage

The [router](../apps/api/src/routes/tariffs.routes.ts) validates the session and pagination. The [usage service](../apps/api/src/services/tariff-usage.ts) reads one source for the authenticated owner. The [calculator](../apps/api/src/services/tariff-calculation.ts) handles precision, slabs and peak windows. The [optimization service](../apps/api/src/services/tariff-optimization.service.ts) resolves effective prices, ranks costs, checks budgets and saves reports. The [dashboard](../apps/web/src/components/tariffs/TariffDashboard.tsx) uses this same comparison for the table, charts and recommendations.

The [Mongoose models](../apps/api/src/models/tariff.model.ts) use a User reference and timestamps.

| Model | Relationship and indexes |
| --- | --- |
| TariffPlan | One document per revision. A logical planId is shared across revisions. Owner, planId and revision are unique together, as are owner, planId and effective month. A scope and effective month index supports availability queries. |
| TariffPreference | One current planId and optional alertLimit per owner, utility, unit and currency. The server checks the plan belongs to that scope. |
| TariffComparison | Owner-scoped snapshot of the server calculation, including price breakdowns, effective revisions, projections and budget impact. Indexed by scope and creation time. |

Revisions are append-only through the API. The latest revision effective in the billing month wins. The first inactive month is exclusive. An expired revision never revives an older rate. Plans are private to their owner.

## HTTP interface

All paths below are relative to `/api/tariffs`. Use JSON and `Authorization: Bearer <accessToken>` after signing in. Successful responses wrap results in `data`. Errors include `message` and `statusCode`. Invalid requests return 400, invalid sessions 401, inactive accounts 403, unavailable records 404 and conflicting concurrent revisions 409. Creation returns 201.

A scope consists of `utility`, `unit` and ISO currency code `currency`. Dates use UTC billing months in `YYYY-MM` format. List endpoints accept one-based `page` and `limit` (default 20, maximum 100).

| Method | Path | Input and result |
| --- | --- | --- |
| POST | `/session` | Email and password in `email` and `password`. Returns a signed access token. |
| GET | `/plans` | Scope, month, optional name search and pagination. Returns effective plans. |
| POST | `/plans` | Scope and complete pricing rules. Creates revision 1. |
| GET | `/plans/:id` | Latest revision, including future revisions. Use the logical planId. |
| GET, POST | `/plans/:id/revisions` | List newest first or submit a complete revision with a later effective month and unchanged scope. |
| GET, PUT | `/preferences` | Scope in query or body. Write planId and optional alertLimit. Null clears the limit. |
| GET | `/sources` | Scope and pagination. Returns matching meters, bills and available account rates. |
| POST | `/compare` | Scope, month and usage input. Returns the complete comparison and historical prices. |
| POST | `/estimate` | Same inputs. Returns monthly charge breakdowns and budget impact. |
| POST | `/projections` | Same inputs. Returns monthly schedules and annual totals. |
| POST | `/savings` | Same inputs. Returns monthly and annual opportunities and a recommendation. |
| POST | `/simulate` | Manual or interval inputs only. Returns a comparison without saving. |
| GET, POST | `/comparisons` | List saved summaries by scope and page or supply comparison inputs to save a fresh report. |
| GET | `/comparisons/:id` | Original comparison snapshot. |
| GET | `/comparisons/:id/export` | Download the snapshot as a JSON attachment. |

### Pricing and validation

Supply `name`, `effectiveFrom`, optional `expiresBefore`, `fixed`, `taxPercent` and one pricing structure. Send decimal values as strings to preserve up to 15 integer digits and six fractional digits. Missing, negative and nonfinite inputs are rejected. Use explicit zero for free units and waived fees. Tax is between 0 and 100 percent.

- **Progressive pricing** uses 1–32 `slabs` with ascending cumulative `upTo` limits and a `rate` per unit. The last limit must be null. A single open-ended slab gives a flat rate. Each charge equals the rate times the portion of usage above the previous limit and at or below this limit.
- **Time of use** uses `timeOfUse` with integer UTC `startHour` inclusive and `endHour` exclusive, within a day. Multiply the hourly quantities inside and outside that window by `peakRate` and `offPeakRate`. Positive aggregated usage alone cannot price a peak plan.
- **Money** uses scaled integers. Round fixed and combined variable charges half up at the currency precision. Tax equals the rounded subtotal times taxPercent divided by 100, rounded to the same precision. The total is fixed plus variable plus tax. Individual displayed rate charges can differ by a rounding unit from their combined charge.
- **Projection** repeats the selected usage profile over twelve billing months starting with the selected month, applying each month's effective rates. A missing month makes the annual total unavailable. Historical pricing holds usage constant over the twelve months ending in the selected month. It describes changes in prices, not actual spending.
- **Savings** equal current cost minus the lowest eligible cost for the same horizon. Monthly and annual winners can differ. A missing current price yields null savings. Switching fees and seasonal changes are outside the estimate.
- **Budget impact** subtracts the current estimate from each matching active monthly utility allocation covering the month and from the optional personal limit. Saving an over-limit consumption, meter or forecast report creates a high-cost alert and a notification. The unique alert key covers owner, month and scope. Notifications reuse the notification center's alert deduplication key. Simulations and bill scenarios do not send alerts.

### Usage inputs

Use electricity in kWh, water in L, kL or m³, and gas in kg, kWh or m³. Only matching units participate. Supply one `source` per request.

| Source | Required evidence |
| --- | --- |
| consumption (default) | Exactly covered calendar month of non-overlapping Consumption periods. Gaps are unavailable. |
| meter | Owned, unarchived `meterId` with readings at both month boundaries. Sum recorded deltas after the opening reading. Peak pricing requires continuous hourly intervals. |
| bill | Owned `billId` with compatible usage and currency. Cancelled bills are excluded. Reprices the recorded quantity under the selected month. |
| forecast | At least seven actual daily readings in the preceding 28 days. Uses the existing 30-day forecast as a scenario at the selected rates. |
| manual | Explicit monthly `quantity`, including zero. |
| intervals | Distinct `intervals` containing `start` (UTC `YYYY-MM-DDTHH:00:00Z`) and `usage`. Only submitted hours participate. No extrapolation. |

## Verification

Run from the repository root. The database suite requires a disposable local MongoDB instance. Set `BILLWISE_TEST_MONGO` to its loopback URI with a port and no database name. The suite creates a uniquely named database and drops only that database after testing. Without the variable, the database suite is skipped.

```powershell
$env:BILLWISE_TEST_MONGO = 'mongodb://127.0.0.1:27017'
node --import tsx --test apps/api/tests/tariff.test.ts apps/api/tests/tariff.api.test.ts apps/web/tests/tariffs.test.tsx
npm run typecheck
npm run build
npm audit
```
