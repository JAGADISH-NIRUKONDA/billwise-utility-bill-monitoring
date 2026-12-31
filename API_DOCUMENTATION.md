# BillWise – API Documentation

**Base URL:** `http://localhost:4000`  
**Authentication:** Protected endpoints require `Authorization: Bearer <accessToken>`.

## Endpoints

| Method | Path | Auth / Role | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns API & MongoDB connection status |
| `POST` | `/api/auth/register` | Public | Registers a new user (defaults to `utility_manager`) |
| `POST` | `/api/auth/login` | Public | Authenticates user and returns `{ accessToken, user }` |
| `GET` | `/api/users` | `super_admin` | Paginated user list (`page`, `limit`, `search`, `role`) |
| `POST` | `/api/users` | `super_admin` | Creates user (`name`, `email`, `password`, `role`, `status`) |
| `PATCH` | `/api/users/:id` | `super_admin` | Updates `name`, `role`, `status` (blocks self-demotion/last admin) |
| `DELETE` | `/api/users/:id` | `super_admin` | Soft-deactivates user (`status: 'inactive'`) |
| `GET` | `/api/audit-logs` | `super_admin` | Paginated audit logs (`search`, `action`, `resourceType`, `startDate`, `endDate`) |
| `GET` | `/api/audit-logs/:id` | `super_admin` | Single audit log entry |
| `GET` | `/api/settings` | `super_admin` | Global application settings & non-sensitive system info |
| `PATCH` | `/api/settings` | `super_admin` | Updates global application settings |
| `GET/POST/PATCH/DELETE` | `/api/utility-accounts` | Authenticated | Utility account CRUD |
| `GET/POST/PATCH/DELETE` | `/api/bills` | Authenticated | Bill CRUD |
| `PATCH` | `/api/bills/:id/pay` | Owner / `super_admin` | Atomically settles bill & creates `Payment` record |
| `GET` | `/api/payments` | `finance_manager`, `super_admin` | Paginated payment transaction history |
| `GET/POST` | `/api/consumption/*` | Authenticated | Consumption analytics, records & CSV import/export |
| `GET` | `/api/alerts` | Authenticated | Syncs & lists `OVERDUE_BILL` and `UPCOMING_BILL` alerts |
| `PATCH` | `/api/alerts/:id/acknowledge` | Owner / `super_admin` | Marks alert as acknowledged |
| `GET/POST/PATCH/DELETE` | `/api/budgets` | Authenticated | Budget CRUD & utilization |

## Error Response Format

```json
{
  "success": false,
  "message": "Descriptive error message",
  "statusCode": 400
}
```
