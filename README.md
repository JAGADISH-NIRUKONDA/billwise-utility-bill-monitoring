# BillWise – Smart Utility Bill Monitoring Platform

A full-stack MERN + TypeScript monorepo for monitoring utility accounts, bills, consumption analytics, budgets, and payments with role-based access control.

## Features

- **Public Website:** Landing page, Sign In, and Registration (`apps/web/src/components/LandingPage.tsx`, `LoginPage.tsx`, `RegisterPage.tsx`).
- **Role-Based Dashboards:** Dedicated workspaces for `super_admin`, `utility_manager`, `analytics_manager`, and `finance_manager`.
- **Atomic Bill Settlement & Payment History:** Conditional bill claim + persisted `Payment` records (`apps/api/src/services/billSettlement.service.ts`).
- **Audit Logs & Global Settings:** MongoDB-persisted administrative audit trail and application settings.

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Vitest + React Testing Library
- **Backend:** Node.js, Express 4, TypeScript, Mongoose 9, `bcryptjs`, `jsonwebtoken`
- **Database:** MongoDB / MongoDB Atlas

## Prerequisites

- Node.js >= 20
- npm >= 10
- MongoDB (local or MongoDB Atlas)

## Installation & Environment Setup

1. Install dependencies from the repository root:
   ```powershell
   npm install
   ```
2. Copy environment examples:
   - `apps/api/.env.example` → `apps/api/.env` (`PORT`, `MONGODB_URI`, `CORS_ORIGIN`, `JWT_SECRET` min 16 chars)
   - `apps/web/.env.example` → `apps/web/.env` (`VITE_API_BASE_URL`)
3. Seed development demo accounts (non-production only):
   ```powershell
   npm --workspace=apps/api run seed:demo
   ```

## Running the Application

- **Backend API (`http://localhost:4000`):** `npm run dev:api`
- **Frontend Web (`http://localhost:5173`):** `npm run dev:web`

## Testing & Build

```powershell
npm --workspace=apps/api test
npm --workspace=apps/web test
npm run typecheck
npm run build
```

## Troubleshooting

- **Missing env vars on startup:** Ensure `apps/api/.env` contains valid `MONGODB_URI` and `JWT_SECRET` (at least 16 characters) and run commands via `npm --workspace=apps/api ...`.
