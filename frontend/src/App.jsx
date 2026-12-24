import { useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { LayoutDashboard, Users, FileText, BarChart3, Settings, LogOut, ShieldAlert, ShieldCheck, Menu, X, Receipt, History, Wallet } from 'lucide-react';
import LandingPage from './pages/LandingPage';
import Dashboard from './pages/Dashboard';
import ClientList from './pages/Clients/ClientList';
import ClientDetail from './pages/Clients/ClientDetail';
import SalesList from './pages/Sales/SalesList';
import VendorList from './pages/Vendors/VendorList';
import VendorDetail from './pages/Vendors/VendorDetail';
import PurchaseList from './pages/Purchases/PurchaseList';
import Reports from './pages/Reports';
import EmployeeList from './pages/Employees/EmployeeList';
import EmployeeDetail from './pages/Employees/EmployeeDetail';
import Attendance from './pages/Attendance/Attendance';
import Expenses from './pages/Expenses/Expenses';
import AccountsList from './pages/Accounts/AccountsList';
import AccountDetail from './pages/Accounts/AccountDetail';
import Ledger from './pages/Ledger/Ledger';
import BankBook from './pages/BankBook/BankBook';
import Login from './pages/Auth/Login';
import Register from './pages/Auth/Register';
import ForgotPassword from './pages/Auth/ForgotPassword';
import CompanyProfile from './pages/CompanyProfile';
import CompanyRequests from './pages/Admin/CompanyRequests';
import GstSummary from './pages/GST/GstSummary';
import ActivityLog from './pages/Activity/ActivityLog';
import { BookOpen, Landmark } from 'lucide-react';
import { ConfirmProvider } from './components/ConfirmDialog';

function PrivateRoute({ children, requiredRole }) {
  const token = localStorage.getItem('token');
  const role = localStorage.getItem('role');

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  if (requiredRole && role !== requiredRole) {
    return <Navigate to={role === 'SUPER_ADMIN' ? '/admin/requests' : '/dashboard'} replace />;
  }

  return children;
}

function Sidebar({ onItemClick }) {
  const location = useLocation();
  const role = localStorage.getItem('role');
  const userName = localStorage.getItem('userName') || 'User';
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const companyName = isSuperAdmin
    ? 'FactoryLedger Admin'
    : localStorage.getItem('companyName') || 'FactoryLedger';
  const companyCode = localStorage.getItem('companyCode');

  const navItems = isSuperAdmin
    ? [
        { name: 'Company Requests', path: '/admin/requests', icon: <ShieldCheck size={20} /> },
      ]
    : [
        { name: 'Dashboard', path: '/dashboard', icon: <LayoutDashboard size={20} /> },
        { name: 'Clients', path: '/clients', icon: <Users size={20} /> },
        { name: 'Sales', path: '/sales', icon: <FileText size={20} /> },
        { name: 'Vendors', path: '/vendors', icon: <Users size={20} /> },
        { name: 'Purchases', path: '/purchases', icon: <FileText size={20} /> },
      ];

  // Only Owners can see Employees and Attendance
  if (role === 'OWNER') {
    navItems.push(
      { name: 'Employees', path: '/employees', icon: <Users size={20} /> },
      { name: 'Attendance', path: '/attendance', icon: <FileText size={20} /> }
    );
  }

  if (!isSuperAdmin) {
    navItems.push(
      { name: 'Expenses', path: '/expenses', icon: <FileText size={20} /> },
      { name: 'Accounts', path: '/accounts', icon: <Wallet size={20} /> },
      { name: 'Ledger', path: '/ledger', icon: <BookOpen size={20} /> },
      { name: 'GST Summary', path: '/gst', icon: <Receipt size={20} /> }
    );
  }

  if (role === 'OWNER') {
    navItems.push(
      { name: 'Bank Book', path: '/bank-book', icon: <Landmark size={20} /> },
      { name: 'Activity Log', path: '/activity', icon: <History size={20} /> }
    );
  }

  const handleLogout = () => {
    localStorage.clear();
    window.location.href = '/';
  };

  return (
    <div className="w-64 bg-card border-r border-border h-screen flex flex-col justify-between">
      <div className="flex flex-col flex-1 overflow-y-auto">
        <Link
          to={isSuperAdmin ? '/admin/requests' : '/company'}
          onClick={onItemClick}
          title={isSuperAdmin ? 'Admin Panel' : 'Company Profile'}
          className={`block p-6 border-b border-border transition-colors hover:bg-muted/60 ${
            location.pathname === '/company' || location.pathname === '/admin/requests' ? 'bg-muted/60' : ''
          }`}
        >
          <div className="flex items-center gap-2 mb-2">
            <img
              src="/app-logo.png"
              alt="FactoryLedger"
              className="w-8 h-8 object-contain shrink-0"
            />
            <span className="text-sm font-bold tracking-tight text-foreground truncate">{companyName}</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Role: <span className="font-semibold text-primary">{role}</span></p>
          {role === 'OWNER' && companyCode && (
            <p className="text-[10px] text-muted-foreground/80 mt-1 font-mono truncate">Invite Code: {companyCode}</p>
          )}
        </Link>
        
        <nav className="flex-1 px-4 space-y-1.5 mt-6">
          {navItems.map((item) => {
            const active = location.pathname === item.path || (item.path !== '/dashboard' && location.pathname.startsWith(item.path));
            return (
              <Link
                key={item.name}
                to={item.path}
                onClick={onItemClick}
                className={`flex items-center space-x-3 px-4 py-2.5 rounded-lg transition-all duration-200 text-sm ${
                  active 
                    ? 'bg-primary text-primary-foreground font-semibold shadow-sm' 
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {item.icon}
                <span>{item.name}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-border space-y-2">
        <div className="px-4 py-2 text-xs text-muted-foreground">
          Logged in as <span className="font-medium text-foreground block truncate">{userName}</span>
        </div>
        <button 
          onClick={handleLogout}
          className="flex items-center space-x-3 px-4 py-2.5 text-red-600 hover:text-red-500 w-full rounded-lg transition-colors hover:bg-red-50/50 font-medium text-sm"
        >
          <LogOut size={18} />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );
}

function MainLayout() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const role = localStorage.getItem('role');
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const companyName = isSuperAdmin
    ? 'FactoryLedger Admin'
    : localStorage.getItem('companyName') || 'FactoryLedger';

  return (
    <div className="flex h-screen overflow-hidden bg-background flex-col lg:flex-row">
      {/* Mobile Header Bar */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-card border-b border-border sticky top-0 z-30 h-16 shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsMobileMenuOpen(true)}
            className="p-2 -ml-2 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted"
            aria-label="Open menu"
          >
            <Menu size={24} />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/app-logo.png"
              alt="FactoryLedger"
              className="w-7 h-7 object-contain shrink-0"
            />
            <span className="text-lg font-bold text-primary truncate max-w-[200px]">{companyName}</span>
          </div>
        </div>
      </header>

      {/* Desktop Sidebar */}
      <div className="hidden lg:flex shrink-0">
        <Sidebar />
      </div>

      {/* Mobile Drawer (visible on mobile only, when open) */}
      <div className={`fixed inset-0 z-50 lg:hidden transition-opacity duration-300 ${isMobileMenuOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}>
        {/* Backdrop overlay */}
        <div 
          onClick={() => setIsMobileMenuOpen(false)}
          className={`fixed inset-0 bg-background/80 backdrop-blur-sm transition-opacity duration-300 ${isMobileMenuOpen ? "opacity-100" : "opacity-0"}`} 
        />
        
        {/* Drawer container */}
        <div className={`fixed inset-y-0 left-0 w-64 max-w-[80vw] bg-card border-r border-border h-full flex flex-col z-50 transition-transform duration-300 ease-in-out transform ${isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"}`}>
          {/* Close button */}
          <div className="absolute top-4 right-4 z-50">
            <button 
              onClick={() => setIsMobileMenuOpen(false)}
              className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
          </div>
          <Sidebar onItemClick={() => setIsMobileMenuOpen(false)} />
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden">
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
          <Routes>
            {isSuperAdmin ? (
              <>
                <Route path="/admin/requests" element={
                  <PrivateRoute requiredRole="SUPER_ADMIN">
                    <CompanyRequests />
                  </PrivateRoute>
                } />
                <Route path="*" element={<Navigate to="/admin/requests" replace />} />
              </>
            ) : (
              <>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/clients" element={<ClientList />} />
                <Route path="/clients/:id" element={<ClientDetail />} />
                <Route path="/sales" element={<SalesList />} />
                <Route path="/vendors" element={<VendorList />} />
                <Route path="/vendors/:id" element={<VendorDetail />} />
                <Route path="/purchases" element={<PurchaseList />} />
                <Route path="/reports" element={<Reports />} />
                
                {/* Restricted to OWNER */}
                <Route path="/employees" element={
                  <PrivateRoute requiredRole="OWNER">
                    <EmployeeList />
                  </PrivateRoute>
                } />
                <Route path="/employees/:id" element={
                  <PrivateRoute requiredRole="OWNER">
                    <EmployeeDetail />
                  </PrivateRoute>
                } />
                <Route path="/attendance" element={
                  <PrivateRoute requiredRole="OWNER">
                    <Attendance />
                  </PrivateRoute>
                } />
                
                <Route path="/expenses" element={<Expenses />} />
                <Route path="/accounts" element={<AccountsList />} />
                <Route path="/accounts/:id" element={<AccountDetail />} />
                <Route path="/ledger" element={<Ledger />} />
                <Route path="/gst" element={<GstSummary />} />
                <Route path="/bank-book" element={
                  <PrivateRoute requiredRole="OWNER">
                    <BankBook />
                  </PrivateRoute>
                } />
                <Route path="/activity" element={
                  <PrivateRoute requiredRole="OWNER">
                    <ActivityLog />
                  </PrivateRoute>
                } />
                <Route path="/company" element={<CompanyProfile />} />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </>
            )}
          </Routes>
        </div>
      </main>
    </div>
  );
}

function App() {
  const token = localStorage.getItem('token');
  const role = localStorage.getItem('role');
  const defaultHome = role === 'SUPER_ADMIN' ? '/admin/requests' : '/dashboard';

  return (
    <ConfirmProvider>
      <Router>
        <Routes>
          <Route path="/" element={token ? <Navigate to={defaultHome} replace /> : <LandingPage />} />
          <Route path="/login" element={!token ? <Login /> : <Navigate to={defaultHome} replace />} />
          <Route path="/register" element={!token ? <Register /> : <Navigate to={defaultHome} replace />} />
          <Route path="/forgot-password" element={!token ? <ForgotPassword /> : <Navigate to={defaultHome} replace />} />
          <Route path="/*" element={
            <PrivateRoute>
              <MainLayout />
            </PrivateRoute>
          } />
        </Routes>
        <Toaster position="top-right" />
      </Router>
    </ConfirmProvider>
  );
}

export default App;
