# BillWise – Requirements Specification

## 1. Project Objectives & Problem Statement

BillWise is a Smart Utility Bill Monitoring Platform designed to centralize utility account management, bill tracking, consumption analytics, budget monitoring, and manual payment recording for organizations.

## 2. User Roles & Permissions

| Role | Access Scope | Implemented Capabilities |
| --- | --- | --- |
| `super_admin` | Platform Administration | User CRUD, role assignment, audit logs, global settings, system monitoring |
| `utility_manager` | Utility Operations | Utility account CRUD (`electricity`, `water`, `gas`, `internet`), bill CRUD & settlement |
| `analytics_manager` | Consumption & Alerts | Consumption trends, comparisons, CSV import/export, smart alert acknowledgement |
| `finance_manager` | Budgets & Finance | Budget CRUD, manual bill settlement, persisted payment history, CSV financial reports |

## 3. Functional Requirements

### Implemented
- **Authentication & Authorization:** User registration (`POST /api/auth/register`, defaults to `utility_manager`), JWT login (`POST /api/auth/login`), `bcryptjs` password hashing, `authenticateToken`, and `requireRole`.
- **Super Admin:** Overview metrics, User Management, Roles & Permissions (with self-role-change & last-Super-Admin protection), Audit Logs, Application Settings, System Monitoring (`/api/health`).
- **Utility Management:** Utility accounts & bills CRUD, atomic bill settlement (`PATCH /api/bills/:id/pay`).
- **Analytics & Smart Alerts:** Consumption summaries/trends, `Alert` generation (`OVERDUE_BILL`, `UPCOMING_BILL`) with deduplication and acknowledgement (`PATCH /api/alerts/:id/acknowledge`).
- **Finance:** Budget CRUD (`/api/budgets`), persisted `Payment` transactions (`/api/payments`), and CSV report export.

### Planned / Future
- Outbound email/SMS notification delivery (currently preference flags only).
- PDF financial report export.
- Online payment gateway integration.

## 4. Non-Functional Requirements

- **Security:** JWT secret & MongoDB URI validated at startup (`apps/api/src/config/env.ts`); `passwordHash` excluded from API responses; production 500 errors masked (`errorHandler.ts`).
- **Reliability:** Atomic conditional bill settlement (`Bill.findOneAndUpdate`) with conditional rollback on `Payment.create` failure.
- **Responsiveness:** Responsive desktop, tablet, and mobile layouts built with Tailwind CSS.
