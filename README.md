# FactoryLedger

A cloud-based financial management platform designed for small and medium manufacturing businesses to manage sales, purchases, expenses, employees, payments, and business finances from a single dashboard.

## Overview

FactoryLedger simplifies factory accounting by centralizing financial operations into one platform. It provides real-time visibility into revenue, expenses, cash flow, pending collections, vendor dues, employee payments, and ledger activity.

The system is built for factory owners, accountants, and administrators who need a simple yet powerful solution for day-to-day financial management.

---

## Features

### Sales Management

* Create and manage sales entries
* Track total, received, and pending amounts
* Maintain complete client work history
* Record multiple payments against a sale
* Export sales reports to Excel

### Client Management

* View complete client profiles
* Track work history and payment history
* Monitor outstanding balances
* Analyze client-specific transactions

### Purchase Management

* Manage purchase records
* Track vendor payments and dues
* Maintain purchase history
* Export purchase reports

### Vendor Management

* Store vendor information
* View vendor transaction history
* Track pending payments
* Monitor vendor balances

### Expense Management

* Record operational expenses
* Categorize expenses
* Track rent, maintenance, utilities, and miscellaneous costs
* Generate expense reports

### Employee Management

* Manage employee records
* Track attendance
* Record salary payments
* Maintain employee payment history

### Payment History

* Support multiple payments per transaction
* Maintain complete payment logs
* Track pending balances automatically

### Ledger System

* Centralized financial ledger
* Automatic income and expense recording
* Cash flow monitoring
* Financial activity tracking

### Dashboard & Analytics

* Sales summary
* Purchase summary
* Expense summary
* Net financial position
* Date-range filtering
* Cash flow analysis
* Pending collections
* Vendor dues
* Recent ledger activity
* Exportable reports

---

## Tech Stack

### Frontend

* React.js
* Vite
* Tailwind CSS
* Axios

### Backend

* Node.js
* Express.js
* JWT Authentication

### Database

* PostgreSQL
* Prisma ORM
* Neon Database

### Deployment

* Vercel (Frontend)
* Render (Backend)
* Neon (Database)

---

## Project Architecture

```text
Frontend (React + Vite)
          │
          ▼
Backend (Node.js + Express)
          │
          ▼
Prisma ORM
          │
          ▼
PostgreSQL (Neon)
```

---

## Key Modules

```text
Dashboard
│
├── Sales
├── Clients
├── Purchases
├── Vendors
├── Expenses
├── Employees
├── Attendance
├── Payment History
└── Ledger
```

---

## Installation

### Clone Repository

```bash
git clone https://github.com/your-username/FactoryLedger.git
cd FactoryLedger
```

### Backend Setup

1. Copy `.env.example` to `.env.development`:
   ```bash
   cp .env.example .env.development
   ```
2. Open `.env.development` and configure your local PostgreSQL database URL and other settings.
3. Install dependencies and generate Prisma Client:
   ```bash
   npm install
   ```
4. Run database migrations targeting your local database:
   ```bash
   npm run prisma:migrate
   ```
5. Start local development server:
   ```bash
   npm run dev
   ```

### Frontend Setup

1. Copy `.env.example` to `.env.development`:
   ```bash
   cp .env.example .env.development
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start local development server:
   ```bash
   npm run dev
   ```

---

## Environment Variables

### Backend Configuration (`.env.development`)

Create a `.env.development` file in the `backend/` directory (you can copy `.env.example` as a starting point):

```env
DATABASE_URL="postgresql://username:password@localhost:5432/database_name"
PORT=5001
JWT_SECRET="your_jwt_secret_here"
FRONTEND_URL="http://localhost:5173"
```

### Frontend Configuration (`.env.development`)

Create a `.env.development` file in the `frontend/` directory (you can copy `.env.example` as a starting point):

```env
VITE_API_URL=http://localhost:5001/api
```

For production (Vercel/Render), configure these environment variables directly in their respective hosting platform dashboards instead of committing `.env` files.

---

## Future Roadmap

* Automated invoice and receipt OCR
* Financial insights and recommendations
* Multi-company support
* Role-based access control
* Advanced reporting and analytics

---

## Deployment

### Frontend

Hosted on Vercel.

### Backend

Hosted on Render.

### Database

Hosted on Neon PostgreSQL.

---

## Author

**Ghanshyam Suthar**

BS Physics (Quantum Technologies)
IIT Jodhpur

GitHub: https://github.com/shyam-003

---