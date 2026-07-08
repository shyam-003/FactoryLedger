# FactoryLedger Production Workflow & Deployment Guide

This document outlines the professional development, migration, seeding, and deployment workflows for the FactoryLedger application. 

---

## 1. Separate Development & Production Environments

To ensure development and testing do not affect your production data, FactoryLedger is configured with two distinct database environments:

### Local Development Database (PostgreSQL)
- **Use Case**: Running the app locally, running tests, seeding mock data, and modifying the schema.
- **Connection String** (in `backend/.env`):
  ```env
  DATABASE_URL="postgresql://testuser:testPass@localhost:5432/factoryledgerdb"
  ```

### Production Database (Neon PostgreSQL)
- **Use Case**: Serving live user traffic. Must **never** be reset, truncated, or populated with seed/demo data.
- **Connection String** (Configured as an environment variable in Render/Vercel settings):
  ```env
  DATABASE_URL="postgresql://neondb_owner:<password>@<neon-host>/neondb?sslmode=require"
  ```

---

## 2. Safe Prisma Migration Workflow

To apply database schema changes safely without data loss, we follow a strict migration workflow.

### Local Development Workflow
1. Modify the schema in `backend/prisma/schema.prisma`.
2. Generate and run the migration on your local database:
   ```bash
   npm run prisma:migrate -- --name <migration_description>
   ```
3. This creates a new SQL migration script inside the `backend/prisma/migrations/` directory. Commit this directory to Git.

### Production Deployment Workflow
During deployment, **only apply migrations using the deploy command**. This executes only pending SQL files in a non-destructive manner.
```bash
npx prisma migrate deploy
```
- Runs against the Neon database URL.
- **Never** prompts to reset the database.
- Applies schema changes (tables, columns, indexes, foreign keys) without touching existing table rows.

### 🚫 Forbidden Production Commands
- **`npx prisma db push`**: Disallowed in production because it does not record migrations in the `_prisma_migrations` table and can make changes that lead to drift.
- **`npx prisma migrate reset` / `prisma db seed`**: Absolutely forbidden. These commands drop schemas, recreate databases, and delete all live user data.

---

## 3. Preserving Production Data (Destructive Migrations)

When Prisma generates a migration that might result in data loss (e.g., making a column required when rows already exist, dropping a column, changing a column type), it will print a warning:

```text
⚠️ We need to introduce a shutdown-level schema change. Data loss might occur.
```

### Safe Strategies for Destructive Schema Changes

1. **Adding a New Field**:
   - Make the field **nullable** (`String?`) or provide a **default value** (`@default("value")`).
   - This allows existing rows to remain intact.
2. **Renaming a Column**:
   - Do **not** rename a column directly in the schema (Prisma will generate SQL that drops the old column and creates a new one, deleting all data!).
   - Instead, create the new column as nullable, migrate the data from the old column to the new column using a custom script, and then remove the old column in a subsequent migration.
3. **Transitioning to Non-Nullable**:
   - If you need a column to be required (`String`), first create it as nullable, write a script/SQL query to populate all existing null values with a default, and then run a second migration to make it required.

---

## 4. Seeding Safety

The seeding script `backend/prisma/seed.js` is built **exclusively** for generating local demo data. It is blocked from ever executing in production.

### Safety Guards Implemented
- The seed script begins with an environment gate:
  ```javascript
  if (
    process.env.NODE_ENV === 'production' || 
    process.env.DATABASE_URL?.includes('neon.tech') || 
    process.env.DATABASE_URL?.includes('aws.neon.tech')
  ) {
    console.error('❌ ERROR: Seeding is disabled in production/Neon environments to prevent data overwriting.');
    process.exit(1);
  }
  ```
- Seeding is never run automatically during migrations (`migrate deploy` does **not** call seeding).
- To seed local data, run manually:
  ```bash
  npm run seed
  ```

---

## 5. Preventing Seed Files from Being Committed

The root `.gitignore` is configured to ignore all seed files:
```text
# OS and Editor files
...
# Prisma Seeding Files
backend/prisma/seed.js
backend/prisma/seed.ts
backend/prisma/generators/
prisma/seed.js
prisma/seed.ts
prisma/generators/
```

### How to Untrack Seed Files (If Already Committed)
If your seeding script was previously committed to GitHub, run the following command to remove it from Git tracking **without** deleting the local files:
```bash
git rm --cached backend/prisma/seed.js
```
Then, commit the deletion:
```bash
git commit -m "chore: stop tracking local seed file"
```
The file will remain on your local disk but will not be pushed to GitHub.

---

## 6. Cloud Deployment Checklists

### Backend Deployment (Render)
1. **Environment Variables**:
   - Add `DATABASE_URL` set to your Neon Connection String.
   - Set `NODE_ENV` to `production`.
2. **Build & Deploy Settings**:
   - **Build Command**: `npm install && npx prisma generate`
   - **Start Command**: `npx prisma migrate deploy && npm start`
   *(This ensures migrations are deployed automatically before the backend starts up).*

### Frontend Deployment (Vercel)
1. Connect your GitHub repository to Vercel.
2. Select the `frontend` subfolder as the root directory.
3. **Environment Variables**:
   - Set `VITE_API_URL` to your live Render backend API URL.
4. **Deploy**: Vercel will build the production assets and deploy the UI.

---

## 7. Production Release Checklist

Before launching any updates, verify this checklist:

- [ ] **Local Changes Tested**: Verify frontend and backend work locally.
- [ ] **Migration Generated**: Run `npm run prisma:migrate` locally to generate the SQL file.
- [ ] **Migration Reviewed**: Open the generated `.sql` file in `prisma/migrations/` and verify no `DROP` or destructive commands exist.
- [ ] **Verify Seed File Ignored**: Ensure `seed.js` is not listed in `git status`.
- [ ] **Backup Neon Database**: Take a manual snapshot of the Neon database console.
- [ ] **Apply Migrations**: Execute `npx prisma migrate deploy` targeting the Neon connection string (either manually or via CI/CD build scripts).
- [ ] **Verify Production Schema**: Check the Neon console to confirm the tables/columns were updated correctly.
- [ ] **Deploy Backend**: Deploy the code to Render.
- [ ] **Deploy Frontend**: Deploy the UI to Vercel.
