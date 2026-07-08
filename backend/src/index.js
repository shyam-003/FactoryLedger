const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const requestLogger = require('./middleware/requestLogger');
const loadEnv = require('./utils/loadEnv');

loadEnv();

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required');
}

const app = express();
const PORT = process.env.PORT || 5001; // default to 5001 as seen in .env

// Behind Render's proxy in production; needed so rate limiting sees real IPs
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim());

app.use(helmet());
app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
app.use(requestLogger);

// Brute-force protection: strict cap on auth attempts per IP
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again after 15 minutes.' }
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// General API guard against abusive traffic
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' }
});
app.use('/api', apiLimiter);

// Routes will be imported here
const authRoutes = require('./routes/auth');
const clientsRoutes = require('./routes/clients');
const salesRoutes = require('./routes/sales');
const dashboardRoutes = require('./routes/dashboard');
const vendorsRoutes = require('./routes/vendors');
const purchasesRoutes = require('./routes/purchases');
const employeesRoutes = require('./routes/employees');
const attendanceRoutes = require('./routes/attendance');
const salariesRoutes = require('./routes/salaries');
const expensesRoutes = require('./routes/expenses');
const ledgerRouter = require('./routes/ledger');
const companyRoutes = require('./routes/company');
const paymentsRoutes = require('./routes/payments');
const vendorPaymentsRoutes = require('./routes/vendorPayments');

app.use('/api/auth', authRoutes);
app.use('/api/clients', clientsRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/vendors', vendorsRoutes);
app.use('/api/purchases', purchasesRoutes);
app.use('/api/employees', employeesRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/salaries', salariesRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/ledger', ledgerRouter);
app.use('/api/company', companyRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/vendor-payments', vendorPaymentsRoutes);

app.get('/', (req, res) => {
  res.send('FactoryLedger API is running');
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
