import { AlertCircle, Building2, Check, Code2, Copy, Lock, Mail, User } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthHeader from '../../components/AuthHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import api from '../../lib/api';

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
        navigate('/dashboard');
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
      <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#FAF8F5] to-[#F5F2EE] text-[#1F2937] font-sans">
        <AuthHeader />
        <div className="flex-1 flex items-center justify-center p-6 relative overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />

        <Card className="w-full max-w-md bg-white border border-border shadow-lg rounded-2xl p-6 text-center space-y-6 relative z-10">
          <div className="mx-auto w-16 h-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center border border-emerald-200">
            <Check className="h-8 w-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold text-foreground">Company Registered!</h2>
            <p className="text-muted-foreground text-xs leading-relaxed font-medium">
              Your company has been successfully created. Give this invite code to your accountant so they can register and join your workspace.
            </p>
          </div>

          <div className="bg-[#F5F2EE] rounded-xl p-4 border border-border flex items-center justify-between gap-4 font-mono text-lg font-bold tracking-wider text-accent shadow-inner">
            <span>{successCode}</span>
            <button
              onClick={copyToClipboard}
              className="p-2 bg-white hover:bg-muted border border-border rounded-lg text-muted-foreground hover:text-foreground transition-all duration-200"
            >
              {copied ? <Check className="h-5 w-5 text-emerald-600" /> : <Copy className="h-5 w-5" />}
            </button>
          </div>

          <Button
            onClick={() => {
              navigate('/dashboard');
              window.location.reload();
            }}
            className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm"
          >
            Go to Dashboard
          </Button>
        </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#FAF8F5] to-[#F5F2EE] text-[#1F2937] font-sans">
      <AuthHeader />
      <div className="flex-1 flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />

      <Card className="w-full max-w-md bg-white border border-border shadow-lg rounded-2xl overflow-hidden p-3 relative z-10">
        <CardHeader className="space-y-2 text-center pb-2">
          <CardTitle className="text-2xl font-extrabold tracking-tight text-foreground">
            Create Account
          </CardTitle>
          <p className="text-muted-foreground text-xs font-medium">
            Set up your organization or join an existing one
          </p>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2 mb-6 bg-[#F5F2EE] p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setRole('OWNER')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                role === 'OWNER' ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Company Owner
            </button>
            <button
              type="button"
              onClick={() => setRole('ACCOUNTANT')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                role === 'ACCOUNTANT' ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Accountant
            </button>
          </div>

          <form onSubmit={handleRegister} className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-semibold animate-fade-in">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="name" className="text-foreground font-semibold text-xs">Full Name</Label>
              <div className="relative">
                <User className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="name"
                  placeholder="John Doe"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="pl-10 text-foreground"
                />
              </div>
            </div>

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
              <Label htmlFor="password" className="text-foreground font-semibold text-xs">Password</Label>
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

            {role === 'OWNER' ? (
              <div className="space-y-2">
                <Label htmlFor="companyName" className="text-foreground font-semibold text-xs">Company Name</Label>
                <div className="relative">
                  <Building2 className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="companyName"
                    placeholder="Acme Industrial Ltd"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="pl-10 text-foreground"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="inviteCode" className="text-foreground font-semibold text-xs">Company Invite Code</Label>
                <div className="relative">
                  <Code2 className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="inviteCode"
                    placeholder="COMP-XXXXXX"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    className="pl-10 text-foreground font-mono"
                  />
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm transition-all duration-200 mt-2"
            >
              {loading ? 'Registering...' : 'Register'}
            </Button>
          </form>

          <div className="mt-6 text-center text-xs text-muted-foreground font-medium">
            Already have an account?{' '}
            <Link to="/login" className="text-accent hover:underline font-bold transition-colors">
              Sign in
            </Link>
          </div>
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
