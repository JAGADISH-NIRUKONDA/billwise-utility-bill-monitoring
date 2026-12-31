# BillWise – Smart Utility Bill Monitoring Platform

A full-stack MERN + TypeScript monorepo for monitoring utility accounts, bills, consumption analytics, budgets, and payments with role-based access control.

## Features

- **Public Website:** Landing page, Sign In, and Registration (`apps/web/src/components/LandingPage.tsx`, `LoginPage.tsx`, `RegisterPage.tsx`).
- **Role-Based Dashboards:** Dedicated workspaces for `super_admin`, `utility_manager`, `analytics_manager`, and `finance_manager`.
- **Atomic Bill Settlement & Payment History:** Conditional bill claim and persisted `Payment` records (`apps/api/src/services/billSettlement.service.ts`).
- **Audit Logs & Global Settings:** MongoDB-persisted administrative audit trail and application settings.

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Vitest, and React Testing Library.
- **Backend:** Node.js, Express 4, TypeScript, Mongoose 9, `bcryptjs`, and `jsonwebtoken`.
- **Database:** MongoDB / MongoDB Atlas.

## Prerequisites

- Node.js >= 20
- npm >= 10
- MongoDB (local or MongoDB Atlas)

## Installation & Environment Setup

1. Install dependencies from the repository root:

   ```powershell
   npm install
   ```

2. Configure environment files:

   - Copy `apps/api/.env.example` to `apps/api/.env`.
   - Configure `PORT`, `MONGODB_URI`, `CORS_ORIGIN`, and `JWT_SECRET` (minimum 16 characters).
   - Copy `apps/web/.env.example` to `apps/web/.env`.
   - Configure `VITE_API_BASE_URL`.

3. Seed development demo accounts (non-production only):

   ```powershell
   npm --workspace=apps/api run seed:demo
   ```

## Running the Application

- **Backend API:** `http://localhost:4000`

  ```powershell
  npm run dev:api
  ```

- **Frontend Web:** `http://localhost:5173`

  ```powershell
  npm run dev:web
  ```

## Testing & Build

Run the following commands from the repository root:

```powershell
npm --workspace=apps/api test
npm --workspace=apps/web test
npm run typecheck
npm run build
```

## Troubleshooting

- **Missing environment variables:** Ensure `apps/api/.env` contains a valid `MONGODB_URI` and `JWT_SECRET` with at least 16 characters.
- **Database connection problems:** Verify the MongoDB connection string, database credentials, and Atlas network access configuration.
- **API startup issues:** Confirm that the API environment variables are configured and run API workspace commands from the repository root.
- **Frontend API connection issues:** Verify `VITE_API_BASE_URL` and ensure the backend API is running.

## Analytics & Smart Alerts Integration

- `GET /api/analytics/overview` — Returns unified electricity, water, and gas consumption analytics, tariff-based estimated and projected monthly expenses, budget and goal threshold status, savings opportunities, weekly and monthly summaries, utility health indicators, and an integrated alerts, reminders, and forecast timeline.
- `GET /api/analytics/reports?period=weekly|monthly` — Returns structured weekly or monthly utility consumption reports and savings opportunities.
- `POST /api/analytics/sync-alerts` — Executes the cross-module integration workflow for anomaly detection, alert priority management, forecast preventive alerts, goal and budget threshold alerts, and upcoming bill reminders.
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/bulk` — Authenticated in-app notification center APIs.
- `GET /api/reminders`, `POST /api/reminders`, `POST /api/reminders/run-due` — Authenticated reminder scheduling engine APIs.

## Utility Budget & Cost Optimization

- `GET /api/budgets`, `POST /api/budgets`, `PUT/PATCH /api/budgets/:id`, `DELETE /api/budgets/:id` — Authenticated owner-scoped monthly and yearly utility budget CRUD operations.
- `GET /api/budgets/:id/utilization` — Computes utility spending, remaining budget, utilization percentage, projected month-end spending, and threshold warnings.
- `GET /api/budgets/dashboard?month=YYYY-MM&utility=all|electricity|water|gas` — Aggregates monthly budget summaries, per-utility breakdowns, projected overruns, historical performance, savings, recommendations, and threshold warnings.
- `POST /api/budgets/alerts/sync` — Synchronizes budget utilization alerts and notifications.

## Carbon Footprint & Sustainability

- `GET /api/carbon/dashboard?interval=daily|weekly|monthly|yearly&utility=all|electricity|water|gas&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&region=...` — Calculates estimated carbon emissions (`kg CO2e`) using configured emission factors and provides sustainability summaries and recommendations.
- `GET /api/carbon/breakdown`, `GET /api/carbon/export?format=csv|json` — Provides utility-wise carbon emission breakdowns and downloadable sustainability reports.
- `GET /api/carbon/factors`, `POST /api/carbon/factors`, `DELETE /api/carbon/factors/:id` — Manages configurable emission factors.
- `GET /api/carbon/goals`, `POST /api/carbon/goals`, `PATCH /api/carbon/goals/:id`, `DELETE /api/carbon/goals/:id` — Supports sustainability goal creation, editing, and tracking.
- `POST /api/carbon/alerts/sync` — Generates threshold alerts and notifications when calculated carbon emissions exceed configured goal limits.

## Smart Meter Management

- `GET /api/meters`, `POST /api/meters`, `GET /api/meters/:id`, `PATCH /api/meters/:id`, `POST /api/meters/:id/archive` — Supports meter registration, editing, searching, filtering, pagination, and archival.
- `POST /api/meters/:id/readings`, `GET /api/meters/readings`, `GET /api/meters/readings/export` — Supports manual meter readings, consumption delta computation, duplicate prevention, consumption synchronization, abnormal usage alerts, and CSV export.
- `POST /api/meters/:id/maintenance`, `PATCH /api/meters/:id/maintenance/:logId/complete`, `GET /api/meters/summary` — Supports maintenance scheduling, service completion logging, meter health monitoring, and meter-wise consumption analytics.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflow, coding standards, and contribution guidelines.

## Project Documentation

- [REQUIREMENTS.md](REQUIREMENTS.md) — Project requirements and features.
- [TESTING.md](TESTING.md) — Test cases and testing procedures.
- [DIAGRAM.md](DIAGRAM.md) — Architecture, database ERD, and workflow diagrams.
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md) — API endpoint documentation.
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contribution guidelines.
