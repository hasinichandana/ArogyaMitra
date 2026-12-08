import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { validateEmailFormat } from '../utils/authValidation';
import { Alert, BrandLogo, Button, Card } from '../components/common/UI';

export default function ForgotPasswordPage() {
  const { forgotPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [warning, setWarning] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setWarning('');

    const emailErr = validateEmailFormat(email);
    if (emailErr) {
      setError(emailErr);
      return;
    }

    setLoading(true);
    try {
      const res = await forgotPassword({ email: email.trim() });
      const configured = Boolean(res?.data?.email_delivery_configured);
      if (!configured) {
        setWarning(
          res?.message ||
            'Password reset token was generated, but SMTP email delivery is not configured yet on the backend.'
        );
      } else {
        setNotice(
          res?.message ||
            `If an account exists for ${email.trim()}, password reset instructions have been sent.`
        );
      }
    } catch (err) {
      setError(err?.message || 'Unable to process password reset request.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Link to="/">
            <BrandLogo showTagline />
          </Link>
        </div>

        <Card className="p-8">
          <h1 className="text-2xl font-bold text-slate-900">Forgot your password?</h1>
          <p className="mt-1 text-sm text-slate-500">
            Enter your registered email address to request a single-use password reset link.
          </p>

          <Alert type="error" message={error} className="mt-4" />
          <Alert type="warning" message={warning} className="mt-4" />
          <Alert type="success" message={notice} className="mt-4" />

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="forgot-email"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            <Button type="submit" loading={loading} className="w-full" size="lg">
              Send Reset Instructions
            </Button>
          </form>

          <div className="mt-6 flex items-center justify-between text-sm text-slate-600">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 hover:text-emerald-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Sign In
            </Link>
            <Link
              to="/reset-password"
              className="font-semibold text-slate-700 hover:text-slate-900"
            >
              Have a reset token?
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
