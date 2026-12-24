const fs = require('fs');
const path = require('path');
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
const PORT = Number(process.env.PORT) || 5001; // default to 5001 as seen in .env
const HOST = process.env.HOST || undefined;
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : null;
const hasStaticDir = Boolean(STATIC_DIR && fs.existsSync(STATIC_DIR));

// Behind Render's proxy in production; needed so rate limiting sees real IPs
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim());

if (hasStaticDir) {
  allowedOrigins.push(`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`);
}

app.use(hasStaticDir ? helmet({ contentSecurityPolicy: false }) : helmet());
app.use(cors({ origin: allowedOrigins, exposedHeaders: ['Content-Disposition'] }));
app.use(express.json({ limit: '5mb' }));
app.use(requestLogger);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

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
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);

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
const bankBookRoutes = require('./routes/bankBook');
const adminRoutes = require('./routes/admin');
const gstRoutes = require('./routes/gst');
const auditLogRoutes = require('./routes/auditLogs');
const accountsRoutes = require('./routes/accounts');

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
app.use('/api/bank-book', bankBookRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/gst', gstRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/accounts', accountsRoutes);

if (hasStaticDir) {
  app.use(express.static(STATIC_DIR));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(STATIC_DIR, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send('FactoryLedger API is running');
  });
}

const onListen = () => {
  console.log(`Server is running on ${HOST ? `${HOST}:` : 'port '}${PORT}`);
};

if (HOST) {
  app.listen(PORT, HOST, onListen);
} else {
  app.listen(PORT, onListen);
}
