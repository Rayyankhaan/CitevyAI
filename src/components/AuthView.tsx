'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { isSupabasePublicConfigured } from '../lib/env';
import { getSupabaseBrowserClient } from '../lib/supabase/client';
import { authCredentialsSchema } from '../lib/validation/schemas';
import { BRAND } from '../config/brand';
import { PlanTierId } from '../types/rankpilot';
import { BrandLogo, FigmaIcon } from './ui/FigmaPrimitives';

interface AuthViewProps {
  initialMode?: 'signin' | 'signup';
  selectedPlan?: PlanTierId;
  nextPath?: string;
  initialError?: string;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialMode = 'signin',
  selectedPlan,
  nextPath = '/dashboard',
  initialError = '',
}) => {
  const router = useRouter();
  const supabaseConfigured = isSupabasePublicConfigured();

  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialError);
  const [successMsg, setSuccessMsg] = useState('');

  const safeNext = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const parsed = authCredentialsSchema.safeParse({
      email,
      password,
      fullName: mode === 'signup' ? fullName : undefined,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Please check your credentials.');
      return;
    }

    if (mode === 'signup' && fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name (at least 2 characters).');
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(
        'Supabase authentication is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, or open the Read-Only Sample Preview below.'
      );
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });
        if (error) {
          setErrorMsg(error.message);
          setLoading(false);
          return;
        }
        router.replace(safeNext);
        router.refresh();
      } else {
        const redirectTarget = `${window.location.origin}/auth/callback?next=${encodeURIComponent('/onboarding')}`;
        const { data, error } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            emailRedirectTo: redirectTarget,
            data: {
              full_name: fullName.trim(),
              selected_plan: selectedPlan ?? 'free',
            },
          },
        });

        if (error) {
          setErrorMsg(error.message);
          setLoading(false);
          return;
        }

        if (data.session) {
          router.replace('/onboarding');
          router.refresh();
        } else {
          setSuccessMsg(
            'Account created. Please check your inbox and click the verification link to continue to Business Setup.'
          );
          setLoading(false);
        }
      }
    } catch {
      setErrorMsg('Unable to reach authentication service. Please try again.');
      setLoading(false);
    }
  };

  const handleOAuthLogin = async () => {
    setErrorMsg('');
    setSuccessMsg('');

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(
        'Google OAuth requires Supabase configuration. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.'
      );
      return;
    }

    setLoading(true);
    const redirectTarget = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectTarget,
      },
    });

    if (error) {
      setErrorMsg(error.message);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] bg-[#080b16] text-[#f8fafc] relative">
      {/* Floating Brand Header */}
      <div className="absolute left-6 sm:left-9 top-6 z-20 flex items-center gap-8">
        <button type="button" onClick={() => router.push('/')}>
          <BrandLogo variant="auth" />
        </button>
        <button
          type="button"
          onClick={() => router.push('/')}
          className="hidden sm:inline-flex items-center gap-1.5 text-[12px] text-[#778399] hover:text-white transition-colors"
        >
          <span className="rotate-180 inline-flex">
            <FigmaIcon name="arrow" size={14} />
          </span>
          <span>Back to home</span>
        </button>
      </div>

      {/* Left Auth Form Column */}
      <div className="flex items-center justify-center px-5 pt-24 pb-12">
        <div className="w-full max-w-[400px] page-enter">
          <div className="w-11 h-11 rounded-[11px] border border-[rgba(82,120,255,0.24)] bg-[rgba(82,120,255,0.1)] text-[#8fa6fb] grid place-items-center mb-5">
            <FigmaIcon name="spark" size={20} />
          </div>

          <h1 className="text-[28px] font-semibold tracking-[-0.04em] text-white">
            {mode === 'signin' ? `Sign in to ${BRAND.name}` : 'Start growing everywhere'}
          </h1>
          <p className="mt-1.5 text-[13px] leading-[1.6] text-[#929cb3]">
            {selectedPlan
              ? `Selected plan: ${selectedPlan.toUpperCase()} · Sign in or create your ${BRAND.name} workspace.`
              : `Create your ${BRAND.name} workspace and discover how customers find your brand across search and AI.`}
          </p>

          {!supabaseConfigured && (
            <div className="mt-4 px-3.5 py-2.5 rounded-lg border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] text-[#fcd34d] text-[12px] leading-[1.5]">
              Supabase credentials are not configured in this environment yet. You can still inspect the full UI via Sample Data Preview below.
            </div>
          )}

          {/* Mode Toggle */}
          <div className="mt-5 grid grid-cols-2 gap-1 p-1 rounded-lg border border-[rgba(148,163,184,0.14)] bg-[rgba(255,255,255,0.03)]">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`h-8 rounded-md text-[12px] font-medium transition-colors ${
                mode === 'signin'
                  ? 'bg-[rgba(82,120,255,0.2)] text-white border border-[rgba(82,120,255,0.35)]'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className={`h-8 rounded-md text-[12px] font-medium transition-colors ${
                mode === 'signup'
                  ? 'bg-[rgba(82,120,255,0.2)] text-white border border-[rgba(82,120,255,0.35)]'
                  : 'text-[#94a3b8] hover:text-white'
              }`}
            >
              Create account
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleOAuthLogin}
            className="rp-btn-secondary w-full h-11 rounded-[9px] mt-4 flex items-center justify-center gap-2.5 text-[13px] font-medium disabled:opacity-60"
          >
            <b className="text-[#6d8fff] font-bold">G</b>
            <span>Continue with Google</span>
          </button>

          <div className="relative my-5 text-center border-t border-[rgba(148,163,184,0.14)]">
            <span className="relative -top-2.5 px-3 bg-[#080b16] text-[11px] text-[#64748b]">
              or continue with email
            </span>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {mode === 'signup' && (
              <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                <span>Full name</span>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Kim"
                  className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
                />
              </label>
            )}

            <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
              <span>Work email</span>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
              <span>Password</span>
              <input
                id="auth-password"
                type="password"
                required
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
              />
            </label>

            {errorMsg && (
              <div
                role="alert"
                className="px-3 py-2 rounded-lg border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] text-[#fca5a5] text-[12px]"
              >
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="px-3 py-2 rounded-lg border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.1)] text-[#86efac] text-[12px]"
              >
                {successMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="rp-btn-primary h-11 rounded-[9px] mt-1 text-[13px] font-semibold disabled:opacity-60"
            >
              {loading
                ? 'Authenticating workspace...'
                : mode === 'signin'
                ? 'Sign in to Dashboard'
                : 'Create account & Continue'}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-[rgba(148,163,184,0.14)] flex items-center justify-between text-[12px]">
            <span className="text-[#738096]">Just exploring?</span>
            <button
              type="button"
              onClick={() => router.push('/dashboard?preview=sample')}
              className="text-[#88a0f8] font-medium hover:underline"
            >
              Open Sample Data Preview →
            </button>
          </div>
        </div>
      </div>

      {/* Right Atmospheric Orbital Column */}
      <div className="hidden lg:flex flex-col justify-between p-16 border-l border-[rgba(148,163,184,0.1)] bg-[radial-gradient(circle_at_50%_40%,rgba(82,120,255,0.16),transparent_48%),linear-gradient(145deg,#0d1325,#080b16)]">
        <div className="my-auto">
          <div className="auth-orbit">
            <BrandLogo compact size="lg" />
            <span
              className="absolute -top-1 w-2.5 h-2.5 rounded-full bg-[#5278ff]"
              style={{ boxShadow: '0 0 18px #5278ff' }}
            />
            <span
              className="absolute right-2 bottom-10 w-2.5 h-2.5 rounded-full bg-[#8b5cf6]"
              style={{ boxShadow: '0 0 18px #8b5cf6' }}
            />
            <span
              className="absolute -left-1 top-1/2 w-2.5 h-2.5 rounded-full bg-[#22d3ee]"
              style={{ boxShadow: '0 0 18px #22d3ee' }}
            />
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#22d3ee] mb-2">
            {BRAND.tagline}
          </p>
          <h2 className="text-[34px] font-semibold leading-[1.1] tracking-[-0.045em] text-[#f5f7ff]">
            {BRAND.promise}
          </h2>
          <p className="mt-3 max-w-[380px] text-[13px] leading-[1.7] text-[#929cb3]">
            Monitor Google Search rankings, track ChatGPT, Gemini, Perplexity, and Claude citations, and deploy verified AutoPilot fixes.
          </p>
        </div>
      </div>
    </div>
  );
};
