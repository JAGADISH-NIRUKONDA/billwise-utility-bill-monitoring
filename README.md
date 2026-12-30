# BillWise – Smart Utility Bill Monitoring Platform

A monorepo for the BillWise platform, built with React, TypeScript, Tailwind CSS, Node.js, Express, and MongoDB/Mongoose.

## Project Structure

```text
.
├── apps/
│   ├── api/          # Node.js + Express + TypeScript + Mongoose backend
│   └── web/          # React + TypeScript + Vite + Tailwind CSS frontend
├── package.json      # Root workspace & scripts
└── README.md
```

## Prerequisites

- Node.js >= 20
- npm >= 10
- MongoDB (local instance or MongoDB Atlas URI)

## Setup

1. **Install dependencies** from the repository root:

   ```bash
   npm install
   ```

2. **Configure environment variables**:

   Copy the example files and update values as needed:

   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env
   ```

## Running the Applications

Frontend and backend can run independently:

### Backend (`apps/api`)

```bash
npm run dev:api
```

- Runs on `http://localhost:4000` by default.
- Health check endpoint: `GET /api/health`

### Frontend (`apps/web`)

```bash
npm run dev:web
```

- Runs on `http://localhost:5173` by default.

## Build & Type-Check

```bash
# Type-check both apps
npm run typecheck

# Build both apps
npm run build
```

## Analytics & Smart Alerts Integration

- `GET /api/analytics/overview` — Returns unified electricity, water, and gas consumption analytics, tariff-based estimated/projected monthly expenses (or `tariffAvailable: false` when account tariff metadata is absent), active budget/goal threshold status, savings opportunities, weekly/monthly summaries, utility health indicators, and an integrated alerts/reminders/forecast timeline.
- `GET /api/analytics/reports?period=weekly|monthly` — Returns structured weekly or monthly utility consumption reports and savings opportunities.
- `POST /api/analytics/sync-alerts` — Executes the idempotent cross-module integration workflow: anomaly detection to alert priority management and notification center, forecast preventive alerts, goal/budget threshold alerts, and 1/3/5/7-day upcoming bill reminders.
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/bulk` — Authenticated In-App Notification Center APIs.
- `GET /api/reminders`, `POST /api/reminders`, `POST /api/reminders/run-due` — Authenticated Reminder Scheduling Engine APIs.

## Utility Budget & Cost Optimization

- `GET /api/budgets`, `POST /api/budgets`, `PUT/PATCH /api/budgets/:id`, `DELETE /api/budgets/:id` — Authenticated owner-scoped monthly/yearly utility budget CRUD supporting separate electricity, water, and gas allocations and `month` (`YYYY-MM`) windows.
- `GET /api/budgets/:id/utilization` — Computes real utility spending, remaining budget, utilization percentage, projected month-end spend, and 50/75/90/100% threshold warnings.
- `GET /api/budgets/dashboard?month=YYYY-MM&utility=all|electricity|water|gas` — Aggregates monthly budget summaries, per-utility breakdowns, projected overrun detection, 6-month historical performance with month-over-month savings, cost optimization recommendations, and threshold warnings.
- `POST /api/budgets/alerts/sync` — Synchronizes deduplicated 50%, 75%, 90%, and 100% budget utilization alerts and notifications.

## Carbon Footprint & Sustainability

- `GET /api/carbon/dashboard?interval=daily|weekly|monthly|yearly&utility=all|electricity|water|gas&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&region=...` — Calculates factor-backed estimated carbon emissions (`kg CO2e`), clearly labeling unavailable calculations when no emission factor is configured, along with monthly impact summaries, reduction history, sustainability goals, and recommendations.
- `GET /api/carbon/breakdown`, `GET /api/carbon/export?format=csv|json` — Utility-wise carbon emission breakdown and downloadable CSV/JSON sustainability reports.
- `GET /api/carbon/factors`, `POST /api/carbon/factors`, `DELETE /api/carbon/factors/:id` — Configurable emission factors with source, region, unit, and effective date.
- `GET /api/carbon/goals`, `POST /api/carbon/goals`, `PATCH /api/carbon/goals/:id`, `DELETE /api/carbon/goals/:id` — Authenticated sustainability goal creation, editing, and tracking.
- `POST /api/carbon/alerts/sync` — Generates deduplicated threshold alerts and notifications when calculated carbon emissions exceed goal limits.

## Smart Meter Management

- `GET /api/meters`, `POST /api/meters`, `GET /api/meters/:id`, `PATCH /api/meters/:id`, `POST /api/meters/:id/archive` — Authenticated meter registration (generating unique internal IDs), editing, listing with search/utility/status/sort/pagination, and archival.
- `POST /api/meters/:id/readings`, `GET /api/meters/readings`, `GET /api/meters/readings/export` — Manual meter reading submission supporting counter resets and meter replacements, consecutive consumption delta computation, duplicate prevention, cross-module `Consumption` syncing, abnormal usage Smart Alerts, and formula-safe CSV export.
- `POST /api/meters/:id/maintenance`, `PATCH /api/meters/:id/maintenance/:logId/complete`, `GET /api/meters/summary` — Maintenance scheduling with `Reminder` and notification integration, service completion logging, meter health monitoring, and meter-wise consumption analytics.
