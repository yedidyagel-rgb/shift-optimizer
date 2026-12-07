import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/useApp';
import { getRoleBadgeStyle } from '../utils/roleStyles';

export const LoginScreen: React.FC = () => {
  const { state, login, quickLogin } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const managerUser = state.users.find((u) => u.userRole === 'Manager');
  const employeeUsers = state.users.filter((u) => u.userRole === 'Employee');
  const primaryEmployee = employeeUsers[0];
  const otherEmployees = employeeUsers.slice(1);

  const [otherEmployeeId, setOtherEmployeeId] = useState<string>(
    otherEmployees[0]?.id ?? ''
  );

  const canSubmit = email.trim().length > 0 && password.length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const res = login(email, password);
    if (!res.ok) {
      setError(res.error ?? 'Invalid email or password.');
    } else {
      setError(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <CalendarClock className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            ShiftOptimizer
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Small Business Shift Scheduling &amp; Availability
          </p>
        </div>

        {/* Login Card */}
        <div className="card-surface p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="name@business.com"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                id="login-error"
                className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            <button
              id="btn-login"
              type="submit"
              disabled={!canSubmit}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              Log In
            </button>
          </form>

          {/* Divider */}
          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Demo Accounts
            </span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Quick Login Buttons */}
          <div className="space-y-2.5">
            {managerUser && (
              <button
                id="btn-quick-login-manager"
                type="button"
                onClick={() => quickLogin(managerUser.id)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50/70"
              >
                <span className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  <span>Quick Login: Manager ({managerUser.name})</span>
                </span>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                  Manager
                </span>
              </button>
            )}

            {primaryEmployee && (
              <button
                id="btn-quick-login-danny"
                type="button"
                onClick={() => quickLogin(primaryEmployee.id)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 transition-colors hover:border-emerald-300 hover:bg-emerald-50/70"
              >
                <span className="flex items-center gap-2.5">
                  <UserCheck className="h-4 w-4 text-emerald-600" />
                  <span>Quick Login: Employee ({primaryEmployee.name})</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    getRoleBadgeStyle(
                      primaryEmployee.employeeRole ?? 'Employee',
                      state.roles
                    ).badge
                  }`}
                >
                  {primaryEmployee.employeeRole ?? 'Employee'}
                </span>
              </button>
            )}

            {/* Compact selector for other demo employees */}
            {otherEmployees.length > 0 && (
              <div className="pt-1">
                <label
                  htmlFor="other-employee-select"
                  className="mb-1.5 block text-xs font-medium text-slate-500"
                >
                  Or sign in as another demo employee:
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="other-employee-select"
                    value={otherEmployeeId}
                    onChange={(e) => setOtherEmployeeId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    {otherEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.employeeRole}) — {emp.email}
                      </option>
                    ))}
                  </select>
                  <button
                    id="btn-quick-login-other"
                    type="button"
                    onClick={() => quickLogin(otherEmployeeId)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                  >
                    <span>Enter</span>
                    <ArrowRight className="h-4 w-4 text-slate-500" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <p className="mt-5 text-center text-xs text-slate-400">
            Demo password for all accounts:{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600">
              1234
            </code>
          </p>
        </div>
      </div>
    </div>
  );
};
