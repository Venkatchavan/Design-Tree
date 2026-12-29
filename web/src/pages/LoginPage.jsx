import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CircleAlert, Lock, Mail } from 'lucide-react';
import { useRef, useState } from 'react';
import { loginApi } from '../lib/api.js';
import { resetUserCache } from '../lib/session.js';
import { attendanceApi } from '../lib/api.js';
import Modal from '../components/Modal.jsx';
import ChangePasswordDialog from '../components/ChangePasswordDialog.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import LoginScene from './LoginScene.jsx';
import LoginEye from './LoginEye.jsx';
// 19 Dec 2026: late reasons must be real words, not "." or "!!".
import { isMeaningfulReason, reasonMessage } from '../lib/reasonText.js';

export default function LoginPage({ notice = '' }) {
  const queryClient = useQueryClient();
  const sideRef = useRef(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);
  // Late sign-in (after 9:45 IST): reason prompt before entering the app.
  const [lateOpen, setLateOpen] = useState(false);
  const [lateReason, setLateReason] = useState('');
  const [lateErr, setLateErr] = useState('');
  const [lateSaving, setLateSaving] = useState(false);

  function enterApp() {
    queryClient.invalidateQueries({ queryKey: ['me'] });
  }

  const login = useMutation({
    mutationFn: loginApi,
    onSuccess: (data) => {
      // 07 Dec 2026: nothing cached for a previous login on this browser survives.
      resetUserCache(queryClient);
      const att = data?.attendance;
      if (att?.late && !att?.reasonGiven && att?.workingDay !== false) {
        setLateOpen(true);
        return;
      }
      enterApp();
    },
  });

  async function saveLateReason() {
    if (!isMeaningfulReason(lateReason)) {
      setLateErr(reasonMessage(lateReason, 'A reason is required for signing in after 9:45.'));
      return;
    }
    setLateErr('');
    setLateSaving(true);
    try {
      await attendanceApi.reason({ lateReason: lateReason.trim() });
      setLateOpen(false);
      enterApp();
    } catch (e) {
      setLateErr(e?.message ?? 'Could not save the reason.');
    } finally {
      setLateSaving(false);
    }
  }

  // Cursor-follow spotlight on the showcase panel (sets CSS vars, no re-render).
  function handleSideMove(e) {
    const el = sideRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }

  const errorMsg = login.isError ? login.error.message : '';

  // Browsers expose Caps Lock state on key events (not on focus), so we read it here.
  function trackCaps(e) {
    if (typeof e.getModifierState === 'function') {
      setCapsOn(e.getModifierState('CapsLock'));
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (login.isPending) return;
    login.mutate({ email: email.trim(), password });
  }

  return (
    <div className="login-screen">
      <main className="login-wrap">
        <section className="login-main" aria-labelledby="login-title">
          <div className="login-form-panel">
            <h1 className="login-title" id="login-title">Welcome back</h1>
            {login.isError ? (
              <div className="login-error" id="login-error" role="alert" style={{ display: 'flex' }}>
                <CircleAlert size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            ) : changed ? (
              <p className="login-sub" role="status">Password changed. Sign in with your new password.</p>
            ) : notice ? (
              <div className="login-error" id="login-error" role="alert" style={{ display: 'flex' }}>
                <CircleAlert size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>{notice}</span>
              </div>
            ) : (
              <p className="login-sub">Sign in with your work account to continue.</p>
            )}
            <form onSubmit={handleSubmit}>
              <div className="login-form-row">
                <div className="login-field">
                  <Mail className="login-field-icon" size={16} strokeWidth={1.8} aria-hidden="true" />
                  <input
                    className="form-input"
                    type="email"
                    id="loginEmail"
                    placeholder=" "
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    autoFocus
                    required
                    value={email}
                    aria-invalid={login.isError || undefined}
                    aria-describedby={login.isError ? 'login-error' : undefined}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (login.isError) login.reset();
                    }}
                  />
                  {/* floating label: sits inside the field, moves onto the border on focus / when filled */}
                  <label className="login-float-label" htmlFor="loginEmail">Work email</label>
                </div>
              </div>
              <div className="login-form-row">
                <div className="login-field">
                  <Lock className="login-field-icon" size={16} strokeWidth={1.8} aria-hidden="true" />
                  <input
                    className="form-input has-toggle"
                    type={showPassword ? 'text' : 'password'}
                    id="loginPassword"
                    placeholder=" "
                    autoComplete="current-password"
                    required
                    value={password}
                    aria-invalid={login.isError || undefined}
                    aria-describedby={
                      [login.isError && 'login-error', capsOn && 'login-caps']
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (login.isError) login.reset();
                    }}
                    onKeyDown={trackCaps}
                    onKeyUp={trackCaps}
                    onBlur={() => setCapsOn(false)}
                  />
                  <label className="login-float-label" htmlFor="loginPassword">Password</label>
                  <button
                    type="button"
                    className="login-reveal"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    <LoginEye open={showPassword} />
                  </button>
                </div>
                {capsOn && (
                  <p className="login-caps" id="login-caps" role="status">
                    Caps Lock is on.
                  </p>
                )}
              </div>
              <div className="login-button-frame">
                <button
                  type="submit"
                  className="login-btn"
                  disabled={login.isPending}
                  aria-busy={login.isPending}
                  aria-describedby={login.isError ? 'login-error' : undefined}
                >
                  <span>{login.isPending ? 'Signing in…' : 'Sign in'}</span>
                  {login.isPending ? (
                    <span className="login-button-spinner" aria-hidden="true" />
                  ) : (
                    <ArrowRight
                      className="login-button-arrow"
                      size={17}
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            </form>
            <p className="login-help">
              <button type="button" className="login-change" onClick={() => setChanging(true)}>Change password</button>
            </p>
            <p className="login-help">
              Forgot your password? Ask HR or your administrator to reset it.
            </p>
            <p className="login-help login-help--note">
              Sign-ins are recorded for attendance. A sign-in after 9:45 needs
              a reason.
            </p>
          </div>
        </section>

        <aside
          className="login-side"
          ref={sideRef}
          onPointerMove={handleSideMove}
          aria-label="About DesignTree"
        >
          <div className="login-cursor-glow" aria-hidden="true" />
          <div className="login-brand">
            <BrandLogo className="login-logo" />
          </div>

          <div className="login-side-intro">
            <h2>DT-MIS</h2>
          </div>

          <div className="login-scene">
            <LoginScene />
          </div>

          <div className="login-side-foot">
            <span>DesignTree Service Consultants Pvt. Ltd.</span>
          </div>
        </aside>
      </main>
      {changing && (
        <ChangePasswordDialog
          email={email}
          onClose={() => setChanging(false)}
          onChanged={(address) => {
            setChanging(false);
            setChanged(true);
            login.reset();
            setEmail(address);
            setPassword('');
          }}
        />
      )}
      {lateOpen && (
        <Modal title="You signed in after 9:45" onClose={() => {}}>
          <p style={{ fontSize: 13.5, color: 'var(--ink-muted)', marginBottom: 8 }}>
            Late sign-in needs a reason. Add it to continue.
          </p>
          <div className="form-row">
            <label className="form-label">Reason for late sign-in *</label>
            <textarea
              className="form-input"
              value={lateReason}
              onChange={(e) => setLateReason(e.target.value)}
              placeholder="e.g. Train delayed, client visit ran over"
            />
          </div>
          {lateErr && (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {lateErr}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <button type="button" className="btn-primary" disabled={lateSaving} onClick={saveLateReason}>
              {lateSaving ? 'Saving…' : 'Save reason & continue'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
