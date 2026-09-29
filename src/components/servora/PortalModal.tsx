import { useState } from 'react';
import {
  X,
  ShieldCheck,
  UtensilsCrossed,
  CheckCircle2,
  AlertCircle,
  Mail,
  Lock,
} from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { PortalType } from '../../types';

interface PortalModalProps {
  type: PortalType;
  onClose: () => void;
}

export function PortalModal({
  type,
  onClose,
}: PortalModalProps) {
  const { signIn } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  if (!type) return null;

  const isStaff = type === 'staff';

  const handleSubmit = async (
    e: React.FormEvent
  ) => {
    e.preventDefault();

    setError('');
    setIsLoading(true);

    try {
      if (isStaff) {
        await signIn(email, password);

        setSubmitted(true);

        setTimeout(() => {
          onClose();
        }, 1000);
      } else {
        setError('Guest Portal is coming soon.');
      }
    } catch (err: any) {
      console.error('Portal sign-in failed:', err);

      setError(
        err?.message ||
          'Unable to sign in. Please check your email and password.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-[#031712] border border-[#F7F3EB]/20 rounded-2xl sm:rounded-3xl p-5 sm:p-8 text-[#F7F3EB] shadow-2xl shadow-black/80"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-[#D8D3C8] hover:text-white rounded-full hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-5 pr-8">
          <div className="p-3 rounded-2xl bg-white/10">
            {isStaff ? (
              <ShieldCheck className="w-6 h-6" />
            ) : (
              <UtensilsCrossed className="w-6 h-6" />
            )}
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-[0.2em] text-[#D8D3C8]/80">
              SERVORA ACCESS
            </span>

            <h3 className="text-xl font-serif">
              {isStaff
                ? 'Staff & Kitchen Portal'
                : 'Guest Dining Portal'}
            </h3>
          </div>
        </div>

        {submitted ? (
          <div className="py-8 text-center flex flex-col items-center gap-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-400" />

            <p className="text-sm font-medium">
              Sign in successful.
            </p>

            <p className="text-xs text-[#D8D3C8]">
              Opening your ServeAI workspace...
            </p>
          </div>
        ) : isStaff ? (
          <form
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            <p className="text-xs text-[#D8D3C8] leading-relaxed">
              Authorized access for restaurant staff,
              kitchen teams, managers, and administrators.
            </p>

            <div>
              <label
                htmlFor="portal-email-input"
                className="block text-xs uppercase tracking-wider text-[#D8D3C8] mb-1.5"
              >
                Work Email
              </label>

              <div className="relative">
                <input
                  id="portal-email-input"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="Enter your work email"
                  value={email}
                  onChange={(e) =>
                    setEmail(e.target.value)
                  }
                  className="w-full px-4 py-3 pr-11 bg-black/40 border border-[#F7F3EB]/25 rounded-xl text-[#F7F3EB] placeholder-[#D8D3C8]/40 focus:outline-none focus:border-[#F7F3EB] text-sm"
                />

                <Mail className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#D8D3C8]/50" />
              </div>
            </div>

            <div>
              <label
                htmlFor="portal-password-input"
                className="block text-xs uppercase tracking-wider text-[#D8D3C8] mb-1.5"
              >
                Password
              </label>

              <div className="relative">
                <input
                  id="portal-password-input"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) =>
                    setPassword(e.target.value)
                  }
                  className="w-full px-4 py-3 pr-11 bg-black/40 border border-[#F7F3EB]/25 rounded-xl text-[#F7F3EB] placeholder-[#D8D3C8]/40 focus:outline-none focus:border-[#F7F3EB] text-sm"
                />

                <Lock className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#D8D3C8]/50" />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-400/20">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />

                <p className="text-xs text-red-300">
                  {error}
                </p>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs text-[#D8D3C8] hover:text-white"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={isLoading}
                className="px-6 py-2.5 rounded-full bg-[#F7F3EB] text-[#01120D] text-xs font-semibold hover:bg-white disabled:opacity-50"
              >
                {isLoading
                  ? 'Signing In...'
                  : 'Sign In'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-[#D8D3C8]">
              The Guest Portal will be connected next.
            </p>

            <button
              type="button"
              onClick={onClose}
              className="w-full px-6 py-2.5 rounded-full bg-[#F7F3EB] text-[#01120D] text-xs font-semibold"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}