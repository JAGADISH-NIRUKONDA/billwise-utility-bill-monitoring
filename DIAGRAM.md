# BillWise – Architecture & Workflow Diagrams

## 1. System Architecture

```mermaid
flowchart LR
  User["Browser (React + Vite + Tailwind)"] -->|HTTPS / JSON + Bearer JWT| API["Express API (apps/api)"]
  API -->|Mongoose ODM| DB[("MongoDB Atlas")]
```

## 2. Database Entity Relationship Diagram

```mermaid
erDiagram
  User ||--o{ UtilityAccount : owns
  User ||--o{ Bill : owns
  User ||--o{ Payment : makes
  User ||--o{ Alert : receives
  User ||--o{ AuditLog : performs
  UtilityAccount ||--o{ Bill : generates
  Bill ||--o| Payment : settled_by
```

## 3. Authentication Workflow

```mermaid
sequenceDiagram
  participant C as Client (LoginPage)
  participant A as POST /api/auth/login
  participant D as MongoDB (User)
  C->>A: { email, password }
  A->>D: Find user (+passwordHash)
  A->>A: verifyPassword() & check status === 'active'
  A-->>C: 200 { accessToken, user: { id, name, email, role } }
```

## 4. Bill Settlement Workflow

```mermaid
sequenceDiagram
  participant C as Client
  participant S as settleBillForUser
  participant B as Bill Collection
  participant P as Payment Collection
  C->>S: PATCH /api/bills/:id/pay (Bearer JWT)
  S->>B: findOneAndUpdate({ _id, status: { $ne: 'paid' } }, { status: 'paid' })
  alt Claimed
    S->>P: Payment.create({ billId, userId, amount, status: 'successful' })
    S-->>C: 200 { bill, payment }
  else Already Paid
    S-->>C: 400 / 409 Error
  end
```

## 5. Role-Based Dashboard Navigation

```mermaid
flowchart TD
  App["App.tsx (JWT Session)"] --> SA["super_admin -> DashboardLayout"]
  App --> UM["utility_manager -> UtilityWorkspace"]
  App --> AM["analytics_manager -> AnalyticsWorkspace"]
  App --> FM["finance_manager -> FinanceWorkspace"]
```
