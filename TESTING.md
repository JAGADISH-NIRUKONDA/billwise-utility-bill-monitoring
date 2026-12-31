# BillWise – Testing Guide

## Testing Tools

- **Backend (`apps/api`):** Node.js built-in test runner (`node:test` + `node:assert/strict`) executed via `tsx --test`.
- **Frontend (`apps/web`):** Vitest (`jsdom` environment) + React Testing Library (`@testing-library/react`, `@testing-library/jest-dom`).

## Test Suites

### Backend (`apps/api/src/tests/`) — 20 Tests
- `auth.test.ts`: `hashPassword`/`verifyPassword`, `signAccessToken`/`verifyAccessToken`, `validateBody`, `requireRole`.
- `billSettlement.test.ts`: `authenticateToken` missing header, `settleBillForUser` (invalid ID, missing bill, ownership mismatch, already-paid bill, successful settlement, conditional rollback).
- `domainRules.test.ts`: Alert `dedupeKey` uniqueness, dashboard bill metric calculations.
- `securityAndErrors.test.ts`: `notFoundHandler`, `errorHandler` (production 500 masking, malformed JSON 400), `requireRole` isolation across all 4 roles.
- `settingsAndCsv.test.ts`: `DEFAULT_APPLICATION_SETTINGS` defaults, CSV escaping.
- `utilityAccounts.test.ts`: `UtilityAccount` schema validation, `requireRole('utility_manager', 'super_admin')`.

### Frontend (`apps/web/src/components/__tests__/`) — 8 Tests
- `LoginPage.test.tsx`: Email/password validation, password toggle, mocked `loginRequest` success & error states.
- `RegisterPage.test.tsx`: Required name, email format, password length, confirmation match.
- `UtilityAccountList.test.tsx`: Utility-type and search filtering.
- `DashboardWorkflows.test.tsx`: `FinanceWorkspace` error handling, `UtilityWorkspace` data loading & tab switching, `App` unauthorized role handling.

## Execution Commands

```powershell
npm --workspace=apps/api test
npm --workspace=apps/web test
npm run typecheck
npm run build
```

## Limitations

- Current automated tests are unit and mocked component tests. Live MongoDB integration and browser E2E tests require a running MongoDB instance configured in `apps/api/.env`.
