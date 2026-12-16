import { AlertCircle, Clock, Lock, Mail, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthHeader from '../../components/AuthHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import api from '../../lib/api';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [approvalNotice, setApprovalNotice] = useState(null); // { type: 'PENDING' | 'REJECTED', companyName, message, reason }
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setApprovalNotice(null);
    setLoading(true);

    try {
      const resp = await api.post('/auth/login', { email, password });
      const { token, user } = resp.data;

      localStorage.setItem('token', token);
      localStorage.setItem('role', user.role);
      localStorage.setItem('userName', user.name);

      if (user.role === 'SUPER_ADMIN') {
        localStorage.removeItem('companyName');
        localStorage.removeItem('companyCode');
        navigate('/admin/requests');
      } else {
        localStorage.setItem('companyName', user.company?.name || 'FactoryLedger');
        localStorage.setItem('companyCode', user.company?.invite_code || '');
        navigate('/dashboard');
      }
      window.location.reload();
    } catch (err) {
      console.error(err);
      const data = err.response?.data;
      if (data?.code === 'COMPANY_PENDING') {
        setApprovalNotice({
          type: 'PENDING',
          companyName: data.company_name,
          message: data.error || 'Your request to create a company is still pending admin approval.',
        });
      } else if (data?.code === 'COMPANY_REJECTED') {
        setApprovalNotice({
          type: 'REJECTED',
          companyName: data.company_name,
          message: data.error || 'Your request to create a company was rejected.',
          reason: data.reason || null,
        });
      } else {
        setError(data?.error || 'Login failed. Please check credentials.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#FAF8F5] to-[#F5F2EE] text-[#1F2937] font-sans">
      <AuthHeader />
      <div className="flex-1 flex items-center justify-center p-6 relative overflow-hidden">
        {/* Soft warm neutral ambient blur */}
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />

        <Card className="w-full max-w-md bg-white border border-border shadow-lg rounded-2xl overflow-hidden p-3 relative z-10">
          <CardHeader className="space-y-2 text-center pb-4">
            <div className="mx-auto w-12 h-12 bg-accent/10 rounded-xl flex items-center justify-center border border-accent/20 mb-2">
              <Lock className="text-accent h-5 w-5" />
            </div>
            <CardTitle className="text-2xl font-extrabold tracking-tight text-foreground">
              Welcome Back
            </CardTitle>
            <p className="text-muted-foreground text-xs font-medium">
              Sign in to manage your factory ledger
            </p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLogin} className="space-y-5">
              {approvalNotice?.type === 'PENDING' && (
                <div className="flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs">
                  <Clock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div className="space-y-1">
                    <p className="font-bold">Company Approval Pending</p>
                    <p className="leading-relaxed text-amber-800">
                      {approvalNotice.companyName
                        ? `Your request to create "${approvalNotice.companyName}" is still awaiting administrator approval. Once approved, you can sign in and access your dashboard.`
                        : approvalNotice.message}
                    </p>
                  </div>
                </div>
              )}

              {approvalNotice?.type === 'REJECTED' && (
                <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-xl text-red-900 text-xs">
                  <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <div className="space-y-1">
                    <p className="font-bold">Company Request Rejected</p>
                    <p className="leading-relaxed text-red-800">
                      {approvalNotice.companyName
                        ? `Your request to create "${approvalNotice.companyName}" was rejected by the administrator.`
                        : approvalNotice.message}
                    </p>
                    {approvalNotice.reason && (
                      <p className="pt-1 text-red-700 font-medium">
                        Reason: {approvalNotice.reason}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email" className="text-foreground font-semibold text-xs">Email Address</Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="name@company.com"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10 text-foreground"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-foreground font-semibold text-xs">Password</Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-semibold text-accent hover:underline transition-colors"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10 text-foreground"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm transition-all duration-200"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>

            <div className="mt-6 text-center text-xs text-muted-foreground font-medium">
              Don't have an account?{' '}
              <Link to="/register" className="text-accent hover:underline font-bold transition-colors">
                Create an account
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
