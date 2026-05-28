import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import api from '../../lib/api';
import { User, Mail, Lock, Building2, Code2, AlertCircle, Copy, Check } from 'lucide-react';

export default function Register() {
  const [role, setRole] = useState('OWNER'); // OWNER or ACCOUNTANT
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [successCode, setSuccessCode] = useState('');
  const [copied, setCopied] = useState(false);

  const navigate = useNavigate();

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const payload = {
        name,
        email,
        password,
        role,
        company_name: role === 'OWNER' ? companyName : undefined,
        invite_code: role === 'ACCOUNTANT' ? inviteCode : undefined,
      };

      const resp = await api.post('/auth/register', payload);
      const { token, user } = resp.data;

      localStorage.setItem('token', token);
      localStorage.setItem('role', user.role);
      localStorage.setItem('userName', user.name);
      localStorage.setItem('companyName', user.company.name);
      localStorage.setItem('companyCode', user.company.invite_code);

      if (role === 'OWNER') {
        setSuccessCode(user.company.invite_code);
      } else {
        navigate('/');
        window.location.reload();
      }
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || 'Registration failed. Please check input values.');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(successCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (successCode) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-4 relative overflow-hidden">
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-600/10 blur-[150px]" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-500/10 blur-[150px]" />

        <Card className="w-full max-w-md bg-slate-900/60 backdrop-blur-xl border border-slate-800 shadow-2xl rounded-2xl p-6 text-center space-y-6">
          <div className="mx-auto w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center border border-emerald-500/20">
            <Check className="text-emerald-500 h-8 w-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold text-white">Company Registered!</h2>
            <p className="text-slate-400 text-sm">
              Your company has been successfully created. Give this invite code to your accountant so they can register and join.
            </p>
          </div>

          <div className="bg-slate-950/80 rounded-xl p-4 border border-slate-800 flex items-center justify-between gap-4 font-mono text-lg font-bold tracking-wider text-cyan-400">
            <span>{successCode}</span>
            <button
              onClick={copyToClipboard}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-slate-400 hover:text-slate-100 transition-colors"
            >
              {copied ? <Check className="h-5 w-5 text-emerald-500" /> : <Copy className="h-5 w-5" />}
            </button>
          </div>

          <Button
            onClick={() => {
              navigate('/');
              window.location.reload();
            }}
            className="w-full bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white"
          >
            Go to Dashboard
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-4 relative overflow-hidden">
      <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-600/10 blur-[150px]" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-500/10 blur-[150px]" />

      <Card className="w-full max-w-md bg-slate-900/60 backdrop-blur-xl border border-slate-800 shadow-2xl rounded-2xl overflow-hidden p-2">
        <CardHeader className="space-y-2 text-center pb-2">
          <CardTitle className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-violet-400 to-cyan-400 bg-clip-text text-transparent">
            Create Account
          </CardTitle>
          <p className="text-slate-400 text-sm">
            Set up your organization or join an existing one
          </p>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2 mb-6 bg-slate-950/80 p-1 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setRole('OWNER')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${
                role === 'OWNER' ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Company Owner
            </button>
            <button
              type="button"
              onClick={() => setRole('ACCOUNTANT')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-all ${
                role === 'ACCOUNTANT' ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Accountant
            </button>
          </div>

          <form onSubmit={handleRegister} className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 bg-red-950/50 border border-red-900/50 rounded-lg text-red-400 text-sm">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="name" className="text-slate-300">Full Name</Label>
              <div className="relative">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <Input
                  id="name"
                  placeholder="John Doe"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="pl-10 bg-slate-950/50 border-slate-800 text-slate-100 placeholder:text-slate-600 focus-visible:ring-violet-500"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="email" className="text-slate-300">Email Address</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <Input
                  id="email"
                  type="email"
                  placeholder="name@company.com"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-10 bg-slate-950/50 border-slate-800 text-slate-100 placeholder:text-slate-600 focus-visible:ring-violet-500"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="text-slate-300">Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-10 bg-slate-950/50 border-slate-800 text-slate-100 placeholder:text-slate-600 focus-visible:ring-violet-500"
                />
              </div>
            </div>

            {role === 'OWNER' ? (
              <div className="space-y-2">
                <Label htmlFor="companyName" className="text-slate-300">Company Name</Label>
                <div className="relative">
                  <Building2 className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <Input
                    id="companyName"
                    placeholder="Acme Industrial Ltd"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="pl-10 bg-slate-950/50 border-slate-800 text-slate-100 placeholder:text-slate-600 focus-visible:ring-violet-500"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="inviteCode" className="text-slate-300">Company Invite Code</Label>
                <div className="relative">
                  <Code2 className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <Input
                    id="inviteCode"
                    placeholder="COMP-XXXXXX"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    className="pl-10 bg-slate-950/50 border-slate-800 text-slate-100 placeholder:text-slate-600 focus-visible:ring-violet-500 font-mono"
                  />
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white font-medium py-2 px-4 rounded-lg shadow-lg shadow-violet-500/20 transition-all duration-300"
            >
              {loading ? 'Registering...' : 'Register'}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm text-slate-400">
            Already have an account?{' '}
            <Link to="/login" className="text-violet-400 hover:text-violet-300 hover:underline font-semibold transition-colors">
              Sign in
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
