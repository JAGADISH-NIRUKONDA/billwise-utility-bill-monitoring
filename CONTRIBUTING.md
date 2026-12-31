# Contributing to BillWise

## Prerequisites

- Node.js >= 20, npm >= 10
- MongoDB (local or Atlas)

## Setup

```powershell
npm install
```

Configure `apps/api/.env` and `apps/web/.env` from their `.env.example` files.

## Branch & Commit Conventions

- Create a focused feature branch per task: `git checkout -b feat/<short-feature-name>`
- Use conventional commit messages: `feat(api): ...`, `feat(web): ...`, `fix(api): ...`, `docs: ...`

## Pre-PR Checklist

Run all checks from the repository root before submitting a pull request:

```powershell
npm --workspace=apps/api test
npm --workspace=apps/web test
npm run typecheck
npm run build
git diff --check
```

## Security & Code Quality Rules

- Never commit `.env` files, secrets, or credentials.
- Never expose `passwordHash` or `JWT_SECRET` in responses or logs.
- Enforce `authenticateToken` and `requireRole` on all protected backend routes.
