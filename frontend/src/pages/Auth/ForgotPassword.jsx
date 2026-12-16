import {
  AlertCircle,
  ArrowLeft,
  Check,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthHeader from '../../components/AuthHeader';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import api from '../../lib/api';

export default function ForgotPassword() {
  const [step, setStep] = useState('EMAIL'); // 'EMAIL' | 'RESET' | 'DONE'
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [infoMessage, setInfoMessage] = useState('');
  const [expiresInMinutes, setExpiresInMinutes] = useState(10);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleRequestCode = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const resp = await api.post('/auth/forgot-password', { email: normalizedEmail });
      setEmail(normalizedEmail);
      setOtp('');
      setExpiresInMinutes(resp.data.expiresInMinutes || 10);
      setResendCooldown(resp.data.resendCooldownSeconds || 60);
      setInfoMessage(
        resp.data.message || 'If an account exists with this email, a 6-digit reset code has been sent.'
      );
      setStep('RESET');
    } catch (err) {
      console.error(err);
      const retryAfter = err.response?.data?.retryAfterSeconds;
      if (retryAfter) {
        setResendCooldown(retryAfter);
      }
      setError(err.response?.data?.error || 'Could not send reset code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCooldown > 0 || resending) return;
    setError('');
    setInfoMessage('');
    setResending(true);

    try {
      const resp = await api.post('/auth/forgot-password', { email });
      setOtp('');
      setResendCooldown(resp.data.resendCooldownSeconds || 60);
      setInfoMessage(resp.data.message || 'A new 6-digit reset code has been sent.');
    } catch (err) {
      console.error(err);
      const retryAfter = err.response?.data?.retryAfterSeconds;
      if (retryAfter) {
        setResendCooldown(retryAfter);
      }
      setError(err.response?.data?.error || 'Could not resend reset code.');
    } finally {
      setResending(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/reset-password', {
        email,
        otp: otp.trim(),
        newPassword,
      });
      setStep('DONE');
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.error || 'Password reset failed. Please check the code and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (step === 'DONE') {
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
              <h2 className="text-2xl font-extrabold text-foreground">Password Updated!</h2>
              <p className="text-muted-foreground text-xs leading-relaxed font-medium">
                Your password has been reset successfully. For your security, any previous sessions have been signed out.
              </p>
            </div>

            <Button
              onClick={() => navigate('/login')}
              className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm"
            >
              Sign In with New Password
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
          <CardHeader className="space-y-2 text-center pb-4">
            <div className="mx-auto w-12 h-12 bg-accent/10 rounded-xl flex items-center justify-center border border-accent/20 mb-2">
              <KeyRound className="text-accent h-5 w-5" />
            </div>
            <CardTitle className="text-2xl font-extrabold tracking-tight text-foreground">
              {step === 'EMAIL' ? 'Forgot Password' : 'Reset Password'}
            </CardTitle>
            <p className="text-muted-foreground text-xs font-medium leading-relaxed">
              {step === 'EMAIL'
                ? 'Enter your account email and we will send you a 6-digit verification code.'
                : `Enter the 6-digit code sent to ${email} (expires in ${expiresInMinutes} minutes) and choose a new password.`}
            </p>
          </CardHeader>

          <CardContent>
            {step === 'EMAIL' ? (
              <form onSubmit={handleRequestCode} className="space-y-5">
                {error && (
                  <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-semibold">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email" className="text-foreground font-semibold text-xs">
                    Email Address
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="name@company.com"
                      required
                      autoFocus
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10 text-foreground"
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm"
                >
                  {loading ? 'Sending Reset Code...' : 'Send Reset Code'}
                </Button>

                <div className="text-center text-xs text-muted-foreground font-medium pt-2">
                  Remembered your password?{' '}
                  <Link to="/login" className="text-accent hover:underline font-bold">
                    Back to Sign In
                  </Link>
                </div>
              </form>
            ) : (
              <>
                <form onSubmit={handleResetPassword} className="space-y-4">
                  {error && (
                    <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-semibold">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  {infoMessage && !error && (
                    <div className="flex items-start gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs font-medium">
                      <Check className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                      <span>{infoMessage}</span>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="resetOtp" className="text-foreground font-semibold text-xs">
                      6-Digit Reset Code
                    </Label>
                    <div className="relative">
                      <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="resetOtp"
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

                  <div className="space-y-2">
                    <Label htmlFor="newPassword" className="text-foreground font-semibold text-xs">
                      New Password
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="newPassword"
                        type="password"
                        placeholder="At least 8 characters"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="pl-10 text-foreground"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword" className="text-foreground font-semibold text-xs">
                      Confirm New Password
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="confirmPassword"
                        type="password"
                        placeholder="Re-enter new password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="pl-10 text-foreground"
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={loading || otp.length !== 6}
                    className="w-full bg-accent hover:bg-accent/90 text-white font-semibold py-2.5 h-10 rounded-lg shadow-sm"
                  >
                    {loading ? 'Resetting Password...' : 'Reset Password'}
                  </Button>
                </form>

                <div className="mt-5 flex items-center justify-between text-xs pt-4 border-t border-border">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('EMAIL');
                      setOtp('');
                      setError('');
                      setInfoMessage('');
                    }}
                    className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground font-medium"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Change email
                  </button>

                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={handleResendCode}
                    className="inline-flex items-center gap-1.5 text-accent hover:underline font-semibold disabled:opacity-50 disabled:no-underline"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                  </button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
