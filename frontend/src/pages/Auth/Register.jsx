import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  Clock,
  Code2,
  Copy,
  KeyRound,
  Lock,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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

  const [requireCompanyApproval, setRequireCompanyApproval] = useState(true);
  const [requireEmailVerification, setRequireEmailVerification] = useState(true);

  const [otpStep, setOtpStep] = useState(null); // { email, expiresInMinutes }
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [successCode, setSuccessCode] = useState('');
  const [pendingRequest, setPendingRequest] = useState(null);
  const [copied, setCopied] = useState(false);

  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    api
      .get('/auth/config')
      .then((resp) => {
        if (!active) return;
        if (typeof resp.data?.requireCompanyApproval === 'boolean') {
          setRequireCompanyApproval(resp.data.requireCompanyApproval);
        }
        if (typeof resp.data?.requireEmailVerification === 'boolean') {
          setRequireEmailVerification(resp.data.requireEmailVerification);
        }
      })
      .catch(() => {
        // Fallback to defaults when config endpoint is unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleRegistrationComplete = (data) => {
    if (data?.status === 'PENDING') {
      setPendingRequest({
        companyName: data.company_name || companyName,
        email: data.email || email,
        message: data.message,
      });
      setOtpStep(null);
      return;
    }

    const { token, user } = data;
    localStorage.setItem('token', token);
    localStorage.setItem('role', user.role);
    localStorage.setItem('userName', user.name);
    localStorage.setItem('companyName', user.company.name);
    localStorage.setItem('companyCode', user.company.invite_code || '');

    if (role === 'OWNER') {
      setOtpStep(null);
      setSuccessCode(user.company.invite_code);
    } else {
      navigate('/dashboard');
      window.location.reload();
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setOtpInfo('');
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

      if (requireEmailVerification) {
        const resp = await api.post('/auth/register/request-otp', payload);
        setOtp('');
        setOtpStep({
          email: resp.data.email || email.trim().toLowerCase(),
          expiresInMinutes: resp.data.expiresInMinutes || 10,
        });
        setResendCooldown(resp.data.resendCooldownSeconds || 60);
        setOtpInfo(resp.data.message || 'Verification code sent to your email.');
        return;
      }

      const resp = await api.post('/auth/register', payload);
      handleRegistrationComplete(resp.data);
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || 'Registration failed. Please check input values.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!otpStep) return;

    setError('');
    setOtpInfo('');
    setLoading(true);

    try {
      const resp = await api.post('/auth/register/verify-otp', {
        email: otpStep.email,
        otp: otp.trim(),
      });
      handleRegistrationComplete(resp.data);
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || 'Verification failed. Please check the code and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpStep || resendCooldown > 0 || resending) return;

    setError('');
    setOtpInfo('');
    setResending(true);

    try {
      const resp = await api.post('/auth/register/resend-otp', { email: otpStep.email });
      setOtp('');
      setResendCooldown(resp.data.resendCooldownSeconds || 60);
      setOtpInfo(resp.data.message || 'A new verification code has been sent to your email.');
    } catch (err) {
      console.error(err);
      const retryAfter = err.response?.data?.retryAfterSeconds;
      if (retryAfter) {
        setResendCooldown(retryAfter);
      }
      setError(err.response?.data?.error || 'Could not resend verification code.');
    } finally {
      setResending(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(successCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (pendingRequest) {
    return (
      <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#FAF8F5] to-[#F5F2EE] text-[#1F2937] font-sans">
        <AuthHeader />
        <div className="flex-1 flex items-center justify-center p-6 relative overflow-hidden">
          <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />

          <Card className="w-full max-w-md bg-white border border-border shadow-lg rounded-2xl p-6 text-center space-y-6 relative z-10">
            <div className="mx-auto w-16 h-16 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center border border-amber-200">
              <Clock className="h-8 w-8" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-extrabold text-foreground">Approval Request Sent</h2>
              <p className="text-muted-foreground text-xs leading-relaxed font-medium">
                Your email is verified and your request to create{' '}
                <span className="font-bold text-foreground">{pendingRequest.companyName}</span> has been sent to the app administrator for review.
              </p>
            </div>

            <div className="bg-[#FAF8F5] rounded-xl p-4 border border-border text-left space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground font-medium">Company</span>
                <span className="font-semibold text-foreground truncate">{pendingRequest.companyName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground font-medium">Verified Email</span>
                <span className="font-semibold text-foreground truncate">{pendingRequest.email}</span>
              </div>
              <div className="flex justify-between gap-2 items-center">
                <span className="text-muted-foreground font-medium">Status</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold text-[11px]">
                  <Clock className="h-3 w-3" /> Pending Approval
                </span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Once your request is approved, you can sign in with your email and password to access your dashboard.
            </p>

            <Button
              onClick={() => navigate('/login')}
              className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm"
            >
              Go to Sign In
            </Button>
          </Card>
        </div>
      </div>
    );
  }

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

  if (otpStep) {
    return (
      <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#FAF8F5] to-[#F5F2EE] text-[#1F2937] font-sans">
        <AuthHeader />
        <div className="flex-1 flex items-center justify-center p-6 relative overflow-hidden">
          <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/5 blur-[120px]" />

          <Card className="w-full max-w-md bg-white border border-border shadow-lg rounded-2xl overflow-hidden p-3 relative z-10">
            <CardHeader className="space-y-2 text-center pb-2">
              <div className="mx-auto w-12 h-12 bg-accent/10 text-accent rounded-xl flex items-center justify-center border border-accent/20 mb-1">
                <MailCheck className="h-6 w-6" />
              </div>
              <CardTitle className="text-2xl font-extrabold tracking-tight text-foreground">
                Verify Your Email
              </CardTitle>
              <p className="text-muted-foreground text-xs font-medium leading-relaxed">
                Enter the 6-digit code sent to{' '}
                <span className="font-bold text-foreground">{otpStep.email}</span>.
                It expires in {otpStep.expiresInMinutes} minutes.
              </p>
            </CardHeader>

            <CardContent>
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                {error && (
                  <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-semibold">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {otpInfo && !error && (
                  <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs font-medium">
                    <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{otpInfo}</span>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="otp" className="text-foreground font-semibold text-xs">
                    Verification Code
                  </Label>
                  <div className="relative">
                    <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      maxLength={6}
                      placeholder="123456"
                      required
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="pl-10 text-center font-mono text-lg tracking-[0.4em] font-bold text-foreground"
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={loading || otp.length !== 6}
                  className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm"
                >
                  {loading
                    ? 'Verifying...'
                    : role === 'OWNER' && requireCompanyApproval
                      ? 'Verify & Submit Request'
                      : 'Verify & Create Account'}
                </Button>
              </form>

              <div className="mt-5 flex items-center justify-between text-xs pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep(null);
                    setOtp('');
                    setError('');
                    setOtpInfo('');
                  }}
                  className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground font-medium"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Edit email
                </button>

                <button
                  type="button"
                  disabled={resendCooldown > 0 || resending}
                  onClick={handleResendOtp}
                  className="inline-flex items-center gap-1.5 text-accent hover:underline font-semibold disabled:opacity-50 disabled:no-underline"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                </button>
              </div>
            </CardContent>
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
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10 text-foreground"
                  />
                </div>
              </div>

              {role === 'OWNER' ? (
                <>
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
                  {requireCompanyApproval && (
                    <div className="flex items-start gap-2.5 p-3 bg-amber-50/80 border border-amber-200 rounded-lg text-amber-900 text-xs">
                      <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                      <span>
                        {requireEmailVerification
                          ? 'We will verify your email with a 6-digit code first, then submit your company for administrator approval.'
                          : 'New company requests require administrator approval before you can access the dashboard.'}
                      </span>
                    </div>
                  )}
                </>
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
                {loading
                  ? requireEmailVerification
                    ? 'Sending Verification Code...'
                    : role === 'OWNER' && requireCompanyApproval
                      ? 'Submitting Request...'
                      : 'Registering...'
                  : requireEmailVerification
                    ? 'Send Verification Code'
                    : role === 'OWNER' && requireCompanyApproval
                      ? 'Request Company Approval'
                      : 'Register'}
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
