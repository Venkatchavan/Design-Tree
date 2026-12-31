import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { attendanceApi } from '../lib/api.js';
import { spocApi } from '../lib/spocApi.js';
import {
  entryPathForRole,
  isAttendanceExemptRole,
  isManHourExemptRole,
  performLogout,
  setPendingLogout,
} from '../lib/session.js';
import Modal from './Modal.jsx';
// 19 Dec 2026: late / extra-hours reasons must be real words, not "." or "!!".
import { isMeaningfulReason, reasonMessage } from '../lib/reasonText.js';

export const MAN_HOUR_NOTE = 'Man-hour entry is mandatory before you sign out.';

// 29 Dec 2026: in the SPOC view roleKey is the SPOC role; the sign-out rules (man-hour gate, attendance reasons)
// follow the login's real role, `realRole`.
export default function SignOutButton({ user, roleKey, realRole, className = 'nav-item' }) {
  const gateRole = realRole ?? roleKey;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');
  // Attendance reason gate (late sign-in after 9:45 / early sign-out).
  const [attendOpen, setAttendOpen] = useState(false);
  const [needLate, setNeedLate] = useState(false);
  const [needEarly, setNeedEarly] = useState(false);
  const [lateReason, setLateReason] = useState('');
  const [earlyReason, setEarlyReason] = useState('');
  // Working beyond 8 hours: the reason goes to the reporting TL / PTL for approval.
  const [needExtra, setNeedExtra] = useState(false);
  const [extraReason, setExtraReason] = useState('');
  const [attendErr, setAttendErr] = useState('');
  const [attendInfo, setAttendInfo] = useState(null);
  const [refreshErr, setRefreshErr] = useState('');
  useEffect(() => {
    if (!attendOpen || isAttendanceExemptRole(gateRole)) return;
    let active = true;
    const refresh = async () => {
      try {
        const status = await attendanceApi.status();
        if (!active) return;
        setAttendInfo(status);setNeedLate(!!status.late);setNeedEarly(!!status.underHours);setNeedExtra(!!status.overHours);setRefreshErr('');
      } catch {
        if (active) setRefreshErr('Could not refresh elapsed time. Sign-out is still checked by the server.');
      }
    };
    refresh();const timer = setInterval(refresh, 10000);
    return () => { active = false;clearInterval(timer); };
  }, [attendOpen, gateRole]);
  const elapsed = Number(attendInfo?.elapsedSeconds ?? Number(attendInfo?.durationHours) * 3600);
  const worked = Number.isFinite(elapsed) ? `${Math.floor(elapsed / 3600)}h ${Math.floor((elapsed % 3600) / 60)}m` : 'under 8 hours';

  async function doLogout(reasons) {
    const res = await performLogout(queryClient, reasons);
    if (res?.ok === false) {
      // Server held the session open: a reason is still missing.
      const code = res.error?.data?.code;
      setNeedLate(code === 'LATE_REASON_REQUIRED' ? true : needLate);
      if (code === 'EARLY_LOGOUT_REASON_REQUIRED') {
        setNeedEarly(true);
        setAttendInfo({ durationHours: res.error?.data?.durationHours });
      }
      if (code === 'EXTRA_HOURS_REASON_REQUIRED') {
        setNeedExtra(true);
        setAttendInfo({ durationHours: res.error?.data?.durationHours });
      }
      setAttendErr(res.error?.message ?? 'A reason is required to sign out.');
      setAttendOpen(true);
      return;
    }
    navigate('/');
  }

  // Attendance gate after the man-hour gate: late sign-in (9:45 IST),
  // early sign-out (under 8 hours) and extra hours (beyond 8 hours, or any Sunday / holiday work)
  // each need a reason. Exempt roles skip it entirely.
  async function checkAttendance() {
    if (isAttendanceExemptRole(gateRole)) {
      await doLogout();
      return;
    }
    let s;
    try {
      s = await attendanceApi.status();
    } catch {
      // Status unavailable: fail open — the server still enforces reasons.
      await doLogout();
      return;
    }
    if (!s?.required) {
      await doLogout();
      return;
    }
    const late = !!s.late;
    const early = !!s.underHours;
    const extra = !!s.overHours;
    if (!late && !early && !extra) {
      await doLogout();
      return;
    }
    setNeedLate(late);
    setNeedEarly(early);
    setNeedExtra(extra);
    setAttendInfo(s);
    setAttendErr('');
    setAttendOpen(true);
  }

  async function saveAttendAndLogout() {
    if (needLate && !isMeaningfulReason(lateReason)) {
      setAttendErr(reasonMessage(lateReason, 'A reason is required for signing in after 9:45.'));
      return;
    }
    if (needEarly && !earlyReason.trim()) {
      setAttendErr('A reason is required for signing out before 8 hours.');
      return;
    }
    if (needExtra && !isMeaningfulReason(extraReason)) {
      setAttendErr(reasonMessage(extraReason, 'A reason is required for working beyond 8 hours.'));
      return;
    }
    setAttendErr('');
    setAttendOpen(false);
    await doLogout({
      ...(needLate ? { lateReason: lateReason.trim() } : {}),
      ...(needEarly ? { earlyLogoutReason: earlyReason.trim() } : {}),
      ...(needExtra ? { extraHoursReason: extraReason.trim() } : {}),
    });
  }

  async function handleClick() {
    // Exempt roles (directive + external + superuser): no own man-hour entry, sign out directly.
    if (isManHourExemptRole(gateRole)) {
      await doLogout();
      return;
    }
    setErr('');
    setChecking(true);
    try {
      const s = await spocApi.manHourStatus();
      if (!s?.required || s?.logged) {
        await checkAttendance();
        return;
      }
      setOpen(true);
    } catch (e) {
      // Status endpoint unavailable: fail open to the confirm dialog so the
      // user can still choose, rather than blocking sign-out entirely.
      setOpen(true);
      setErr(e?.message ?? 'Could not verify man-hour status.');
    } finally {
      setChecking(false);
    }
  }

  function goToEntry() {
    setPendingLogout();
    setOpen(false);
    // 30 Dec 2026: the GBS login has no Update Work Progress; its hours are entered in Daily Work.
    const daily = roleKey === 'gbs' && queryClient.getQueryData(['bootstrap'])?.nav?.find((n) => n.view === 'gbs-my-work');
    navigate(daily ? daily.path : entryPathForRole(roleKey));
  }

  return (
    <>
      <button
        type="button"
        className={className}
        style={{ width: 'auto', padding: 8 }}
        title={user?.name ? `Sign out (${user.name})` : 'Sign out'}
        onClick={handleClick}
        disabled={checking}
        aria-label={user?.name ? `Sign out (${user.name})` : 'Sign out'}
      >
        <LogOut size={17} />
      </button>
      {open && (
        <Modal title="Have you entered your man-hours today?" onClose={() => setOpen(false)}>
          <p style={{ fontSize: 13.5, color: 'var(--ink-muted)', marginBottom: 8 }}>
            Your daily man-hour entry keeps project tracking accurate. {MAN_HOUR_NOTE}
          </p>
          {err && (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {err}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <button type="button" className="btn-primary" onClick={() => { setOpen(false); checkAttendance(); }}>
              Yes, sign out
            </button>
            <button type="button" className="approve-btn" onClick={goToEntry}>
              No, take me to entry
            </button>
          </div>
        </Modal>
      )}
      {attendOpen && (
        <Modal title="A reason is needed to sign out" onClose={() => setAttendOpen(false)}>
          <p style={{ fontSize: 13.5, color: 'var(--ink-muted)', marginBottom: 8 }}>
            {needLate && needEarly
              ? `You signed in after 9:45 and have worked ${worked} — both need a reason.`
              : needExtra
                ? (attendInfo?.sundayWork
                  ? `You worked ${worked} on a Sunday / holiday — why? Your reporting TL / PTL and the directors will approve or decline it.`
                  : `You have worked ${worked} — why are you working beyond 8 hours? Your reporting TL / PTL will approve or decline it.${needLate ? ' A reason for the late sign-in is also required.' : ''}`)
              : needLate
                ? 'You signed in after 9:45 — a reason is required.'
                : needEarly ? `You have worked ${worked} — signing out before 8 hours needs a reason.`
                  : `You have worked ${worked}. You can now sign out.`}
          </p>
          {refreshErr && <p role="status">{refreshErr}</p>}
          {needLate && (
            <div className="form-row">
              <label className="form-label">Reason for late sign-in *</label>
              <textarea
                className="form-input"
                value={lateReason}
                onChange={(e) => setLateReason(e.target.value)}
                placeholder="e.g. Train delayed, client visit ran over"
              />
            </div>
          )}
          {needEarly && (
            <div className="form-row">
              <label className="form-label">Reason for early sign-out *</label>
              <textarea
                className="form-input"
                value={earlyReason}
                onChange={(e) => setEarlyReason(e.target.value)}
                placeholder="e.g. Doctor appointment, half-day approved"
              />
            </div>
          )}
          {needExtra && (
            <div className="form-row">
              <label className="form-label">{attendInfo?.sundayWork ? 'Reason for working on a Sunday / holiday *' : 'Reason for working beyond 8 hours *'}</label>
              <textarea
                className="form-input"
                value={extraReason}
                onChange={(e) => setExtraReason(e.target.value)}
                placeholder="e.g. Drawing issue deadline, client submission tomorrow"
              />
            </div>
          )}
          {attendErr && (
            <div className="login-error" role="alert" style={{ display: 'block' }}>
              {attendErr}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <button type="button" className="btn-primary" onClick={saveAttendAndLogout}>
              {needLate || needEarly || needExtra ? 'Save reason & sign out' : 'Sign out'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
