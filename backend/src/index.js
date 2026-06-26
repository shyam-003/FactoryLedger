const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const requestLogger = require('./middleware/requestLogger');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5001; // default to 5001 as seen in .env

app.use(cors());
app.use(express.json());
app.use(requestLogger);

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

app.get('/', (req, res) => {
  res.send('FactoryLedger API is running');
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
