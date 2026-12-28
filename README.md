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
