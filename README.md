# BillWise – Smart Utility Bill Monitoring Platform

BillWise is a TypeScript monorepo for managing utility accounts, bills, payments, consumption, alerts, budgets, carbon estimates, and smart meters. The web dashboard and API run as separate npm workspaces.

## Features

- Maintain utility accounts, track bill due dates and status, attach bill documents, and review payment history and receipts.
- Compare electricity, water, and gas consumption. Review trends, forecasts, anomalies, and alerts.
- Track budgets, sustainability goals, meter readings, and maintenance schedules.

## Technology stack

- **Web** uses React 19, Vite 6, TypeScript, Tailwind CSS 4, Framer Motion, and Lucide.
- **API** uses Node.js, Express 4, TypeScript, Mongoose 9, `bcryptjs`, and `jsonwebtoken`.
- **Storage** uses MongoDB locally or on Atlas.

## Project structure

```text
.
├── apps/
│   ├── api/
│   │   ├── src/          # Express routes, models, services, and configuration
│   │   └── tests/        # API and domain tests
│   └── web/
│       ├── src/          # React components, pages, and API clients
│       └── tests/        # Dashboard and client tests
├── package.json          # Workspace scripts
├── package-lock.json
└── README.md
```

## Prerequisites

Use Node.js 20.19 or newer, npm 10 or newer, and a local MongoDB instance or MongoDB Atlas connection. Node.js 22.17 or newer is recommended for the test commands below.

## Installation and environment setup

Run commands from the repository root. Install dependencies, then copy each environment template only if its local configuration file does not already exist.

```sh
npm install
cp -n apps/api/.env.example apps/api/.env
cp -n apps/web/.env.example apps/web/.env
```

In PowerShell, use `Copy-Item` in place of `cp -n` for files that do not yet exist. Keep local environment files and credentials out of Git.

| File | Variable | Configuration |
| --- | --- | --- |
| `apps/api/.env` | `MONGODB_URI` | Required. Use a `mongodb://` or `mongodb+srv://` connection string. |
| `apps/api/.env` | `JWT_SECRET` | Required. Replace the example value with a private secret of at least 16 characters. |
| `apps/api/.env` | `PORT` | API port, default `4000`. |
| `apps/api/.env` | `CORS_ORIGIN` | Web origin, default `http://localhost:5173`. |
| `apps/api/.env` | `CONSUMPTION_ANOMALY_LOW`, `CONSUMPTION_ANOMALY_MEDIUM`, `CONSUMPTION_ANOMALY_HIGH` | Ascending percentage thresholds, defaulting to 20, 40, and 70. |
| `apps/web/.env` | `VITE_API_BASE_URL` | API origin, default `http://localhost:4000`. |

## Running the application

Start the API in one terminal.

```sh
npm run dev:api
```

Check `GET http://localhost:4000/api/health` for API and MongoDB status. Start the web app in a second terminal and open `http://localhost:5173`.

```sh
npm run dev:web
```

## Testing and build

Run the Node test suites and workspace checks from the root.

```sh
node --import tsx --test "apps/api/tests/*.test.ts"
node --import tsx --test "apps/web/tests/*.test.tsx"
npm run typecheck
npm run build
```

For a single workspace, use `npm run typecheck:api`, `npm run typecheck:web`, `npm run build:api`, or `npm run build:web`. Neither workspace declares a `test` script or a `seed:demo` script in this checkout.

## Troubleshooting

- **Startup fails.** Check `MONGODB_URI`, `JWT_SECRET`, and the port in `apps/api/.env`. Run the workspace commands from the repository root.
- **Database disconnected.** Check the connection string, database credentials, local service, or Atlas network access configuration.
- **Web requests fail.** Check the health endpoint, `VITE_API_BASE_URL`, and `CORS_ORIGIN`. Restart the development servers after configuration changes.
- **Protected endpoints return 401.** Several routes require a verified `req.user`. The current web sign-in screen uses local state, and the [Express entry point](apps/api/src/index.ts) does not mount the authentication router or session middleware. Local sign-in alone cannot authorize these requests.

## API overview

Check the [mounted routers](apps/api/src/index.ts) and [route definitions](apps/api/src/routes) for the current API surface. User administration, audit logs, global settings, and role-based workspaces described in the design documents are not wired into this checkout.

- `/api/utility-accounts` and `/api/bills` manage accounts and bills. Use `GET /api/bills/due-dates` for the due-date view and `PATCH /api/bills/:id/status` for status updates.
- `GET /api/payments` lists payment history. `POST /api/payments` records a payment and `GET /api/payments/:id/receipt` returns a receipt.
- `/api/consumption` supports records, utility summaries, and analytics. `GET /api/alerts` lists alerts and `PATCH /api/alerts/:id/priority` changes priority.

## Analytics and smart alerts

- `GET /api/analytics/overview` combines electricity, water, and gas summaries with weekly and monthly usage, utility health, tariff-based estimated and projected expenses, budgets, goals, savings opportunities, and an alert, reminder, and forecast timeline. Missing tariff metadata produces `tariffAvailable: false`.
- `GET /api/analytics/reports?period=weekly|monthly` returns consumption reports and savings opportunities.
- `POST /api/analytics/sync-alerts` synchronizes anomaly priorities, notifications, preventive forecast alerts, goal and budget thresholds, and upcoming bill reminders at 1, 3, 5, and 7 days. Repeated runs deduplicate alerts.
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, and `POST /api/notifications/bulk` support the in-app notification center.
- `GET /api/reminders`, `POST /api/reminders`, and `POST /api/reminders/run-due` list, schedule, and process reminders.

## Utility budgets and cost optimization

- `GET /api/budgets` and `POST /api/budgets` list and create owner-scoped monthly or yearly budgets with separate electricity, water, and gas allocations. Use `PUT`, `PATCH`, or `DELETE` on `/api/budgets/:id` to maintain them.
- `GET /api/budgets/:id/utilization` calculates spending, remaining budget, utilization, month-end projections, and warnings at 50%, 75%, 90%, and 100%.
- `GET /api/budgets/dashboard?month=YYYY-MM&utility=all|electricity|water|gas` provides monthly totals, utility breakdowns, projected overruns, six months of history, month-over-month savings, recommendations, and warnings.
- `POST /api/budgets/alerts/sync` synchronizes and deduplicates threshold alerts and notifications.

## Carbon footprint and sustainability

- `GET /api/carbon/dashboard?interval=daily|weekly|monthly|yearly&utility=all|electricity|water|gas&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&region=...` estimates emissions in kg CO₂e. The dashboard flags missing factors and includes monthly impact, reduction history, sustainability goals, and recommendations.
- `GET /api/carbon/breakdown` groups estimates by utility. `GET /api/carbon/export?format=csv|json` downloads a report.
- `GET /api/carbon/factors`, `POST /api/carbon/factors`, and `DELETE /api/carbon/factors/:id` manage factors with source, region, unit, and effective date.
- `GET /api/carbon/goals`, `POST /api/carbon/goals`, `PATCH /api/carbon/goals/:id`, and `DELETE /api/carbon/goals/:id` manage sustainability goals.
- `POST /api/carbon/alerts/sync` creates deduplicated alerts and notifications when estimated emissions exceed goal limits.

## Smart meter management

- `GET /api/meters` supports search, utility and status filters, sorting, and pagination. `POST /api/meters` registers a meter with a unique internal ID. Use `GET` or `PATCH` on `/api/meters/:id` for individual meters and `POST /api/meters/:id/archive` to archive them.
- `POST /api/meters/:id/readings` and `GET /api/meters/readings` support manual readings, resets, replacements, consumption deltas, duplicate prevention, consumption synchronization, and abnormal usage alerts. `GET /api/meters/readings/export` produces formula-safe CSV.
- `POST /api/meters/:id/maintenance` schedules maintenance with reminder and notification integration. `PATCH /api/meters/:id/maintenance/:logId/complete` records completion. `GET /api/meters/summary` reports meter health and consumption.

## Project documentation and contributing

- [Requirements](REQUIREMENTS.md) cover objectives, roles, and planned capabilities.
- [Architecture diagrams](DIAGRAM.md) illustrate the intended architecture, database relationships, and workflows.
- [API documentation](API_DOCUMENTATION.md) describes the intended endpoint and role matrix.
- [Testing guide](TESTING.md) outlines test scenarios.
- [Contributing](CONTRIBUTING.md) describes the development workflow and coding standards.

Some companion documents describe planned modules, scripts, and test suites. Use the commands and mounted routes above for this checkout.
