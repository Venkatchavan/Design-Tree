import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config/config.js';
import { User } from '../models/User.js';
import { resolveDraftingRole } from '../utils/draftingRole.js';
import { changePasswordSchema, loginSchema } from '../validation/auth.schema.js';
import { forgetSessionUser } from '../middlewares/auth.js';
import { OFFICE_ONLY, entryAllowed } from '../middlewares/entryAccess.js';
import {
  ATTENDANCE_STANDARD_HOURS,
  EXTRA_HOURS_THRESHOLD,
  isAttendanceExemptRole,
  isLateLogin,
  istDayKey,
} from '../config/attendance.js';
import { AttendanceDay } from '../models/AttendanceDay.js';
import { notifyExtraHoursRequest, recordExtraHours, recordLogin, refreshExtraHours } from './attendance.controller.js';
// 19 Dec 2026: late / extra-hours reasons must be real words, not "." or "!!".
import { REASON_MESSAGE, isMeaningfulReason, reasonMessage } from '../utils/reasonText.js';

const INVALID_MSG =
  "That email and password don't match our records. Try again.";

function cookieOptions(req) {
  const forwardedProto = (req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim();
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure || req.secure || forwardedProto === 'https',
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  };
}

function toPublicUser(user) {
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role,
    employee: user.employee?._id?.toString?.() ?? user.employee?.toString?.() ?? null,
  };
}

export async function login(req, res, next) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: 'Invalid request body.' });
    }
    const { email, password } = parsed.data;

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !user.isActive) {
      return res.status(401).json({ message: INVALID_MSG });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: INVALID_MSG });
    }

    // 18 Dec 2026: office-only logins are refused on the public URL after the password
    // check: no cookie, no attendance record.
    if (!entryAllowed(req.headers, user)) return res.status(403).json(OFFICE_ONLY);

    // Drafting designations always sign in to the Engineer / Drafter dashboard.
    const draftingRole = await resolveDraftingRole(user);
    if (draftingRole && draftingRole !== user.role) {
      user.role = draftingRole;
      await User.updateOne({ _id: user._id }, { $set: { role: draftingRole } });
    }

    const token = jwt.sign(
      { sub: user._id.toString(), email: user.email, role: user.role },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn },
    );

    res.cookie(config.cookieName, token, cookieOptions(req));
    const attendance = await recordLogin(user._id, user.role, new Date());
    return res.status(200).json({ user: toPublicUser(user), attendance });
  } catch (err) {
    return next(err);
  }
}

// 29 Dec 2026: POST /api/auth/change-password, from the sign-in page and open to every login. The current
// password proves who it is, exactly like a sign-in; no session is opened and attendance is not touched.
export async function changePassword(req, res, next) {
  try {
    const parsed = changePasswordSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0].message });
    const { email, currentPassword, newPassword } = parsed.data;
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !user.isActive || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(401).json({ message: "That email and current password don't match our records. Try again." });
    }
    if (!entryAllowed(req.headers, user)) return res.status(403).json(OFFICE_ONLY);
    if (newPassword === currentPassword) return res.status(400).json({ message: 'Choose a new password that is different from the current one.' });
    // Sessions opened with the old password end. Whole seconds, because a token's issue time has no milliseconds.
    const sessionsValidAfter = new Date(Math.floor(Date.now() / 1000) * 1000);
    const passwordHash = await bcrypt.hash(newPassword, 10);
    // The old hash is part of the filter, so a password reset by HR meanwhile is not overwritten.
    const done = await User.updateOne({ _id: user._id, passwordHash: user.passwordHash }, { $set: { passwordHash, sessionsValidAfter } });
    if (!done.modifiedCount) return res.status(409).json({ message: 'This password was just changed by someone else. Try again.' });
    forgetSessionUser(user._id);
    return res.status(200).json({ message: 'Password changed.' });
  } catch (err) {
    return next(err);
  }
}

const logoutSchema = z
  .object({
    lateReason: z.string().trim().optional(),
    earlyLogoutReason: z.string().trim().optional(),
    extraHoursReason: z.string().trim().optional(),
  })
  .catchall(z.unknown());

export async function logout(req, res, next) {
  try {
    // Best-effort attendance bookkeeping: identify the caller from the
    // cookie without requiring auth, so expired sessions still sign out.
    let payload = null;
    try {
      const token = req.cookies?.[config.cookieName];
      if (token) payload = jwt.verify(token, config.jwtSecret);
    } catch {
      payload = null;
    }
    if (payload?.sub) {
      const user = await User.findById(payload.sub);
      if (user && !isAttendanceExemptRole(user.role) && user.employee) {
        const parsed = logoutSchema.safeParse(req.body ?? {});
        const body = parsed.success ? parsed.data : {};
        const dayKey = istDayKey(new Date());
        const doc = await AttendanceDay.findOne({
          employee: user.employee,
          date: dayKey,
        });
        if (doc?.loginAt && !doc.workingDay) {
          // Sunday / holiday: no late or early rule, but the work is extra hours that
          // the reporting TL / PTL and directors approve (07 Nov 2026).
          const now = new Date();
          let requested = false;
          if (!doc.extraHoursReason?.trim()) {
            const reason = body.extraHoursReason?.trim?.() ?? '';
            if (!isMeaningfulReason(reason)) {
              return res.status(400).json({
                message: reasonMessage(reason, 'A reason is required for working on a Sunday or holiday.'),
                code: 'EXTRA_HOURS_REASON_REQUIRED',
                durationHours: Math.round(((now.getTime() - new Date(doc.loginAt).getTime()) / 3600000) * 10) / 10,
              });
            }
            recordExtraHours(doc, reason, user._id, now);
            requested = true;
          } else refreshExtraHours(doc, now);
          doc.logoutAt = now;
          await doc.save().catch(() => {});
          if (requested) await notifyExtraHoursRequest(doc);
        } else if (doc?.loginAt && doc.workingDay) {
          const now = new Date();
          let requested = false;
          const loginMs = new Date(doc.loginAt).getTime();
          // Late-login reason missing and not supplied: hold the session
          // open (don't clear the cookie) until a reason is given.
          if (
            !doc.lateReason?.trim() &&
            doc.workingDay &&
            isLateLogin(new Date(doc.loginAt))
          ) {
            const reason = body.lateReason?.trim?.() ?? '';
            if (!isMeaningfulReason(reason)) {
              return res.status(400).json({
                message: reasonMessage(reason, 'A reason is required for signing in after 9:45.'),
                code: 'LATE_REASON_REQUIRED',
              });
            }
            doc.lateReason = reason;
            doc.decidedBy = user._id;
            doc.decidedAt = now;
          }
          const durationHrs = (now.getTime() - loginMs) / 3600000;
          if (
            durationHrs < ATTENDANCE_STANDARD_HOURS &&
            !doc.earlyLogoutReason?.trim()
          ) {
            const reason = body.earlyLogoutReason?.trim?.() ?? '';
            if (!reason) {
              await doc.save().catch(() => {});
              return res.status(400).json({
                message: `A reason is required for signing out before ${ATTENDANCE_STANDARD_HOURS} hours.`,
                code: 'EARLY_LOGOUT_REASON_REQUIRED',
                durationHours: Math.round(durationHrs * 10) / 10,
              });
            }
            doc.earlyLogoutReason = reason;
            doc.decidedBy = user._id;
            doc.decidedAt = now;
          }
          // Beyond 8 hours: ask why, then queue it for the reporting TL / PTL.
          if (durationHrs > EXTRA_HOURS_THRESHOLD && !doc.extraHoursReason?.trim()) {
            const reason = body.extraHoursReason?.trim?.() ?? '';
            if (!isMeaningfulReason(reason)) {
              await doc.save().catch(() => {});
              return res.status(400).json({
                message: reasonMessage(reason, `A reason is required for working beyond ${EXTRA_HOURS_THRESHOLD} hours.`),
                code: 'EXTRA_HOURS_REASON_REQUIRED',
                durationHours: Math.round(durationHrs * 10) / 10,
              });
            }
            recordExtraHours(doc, reason, user._id, now);
            requested = true;
          } else if (durationHrs > EXTRA_HOURS_THRESHOLD) refreshExtraHours(doc, now);
          doc.logoutAt = now;
          await doc.save().catch(() => {});
          if (requested) await notifyExtraHoursRequest(doc);
        } else if (doc && !doc.logoutAt) {
          doc.logoutAt = new Date();
          await doc.save().catch(() => {});
        }
      }
    }
    res.clearCookie(config.cookieName, cookieOptions(req));
    return res.status(200).json({ message: 'Signed out.' });
  } catch (err) {
    return next(err);
  }
}

export async function me(req, res, next) {
  try {
    const user = await User.findById(req.user.id);
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Not authenticated.' });
    }
    // 29 Dec 2026: in the SPOC view the page sees the SPOC role; the real role stays in actualRole.
    const publicUser = toPublicUser(user);
    if (req.user.actingSpoc) return res.status(200).json({ user: { ...publicUser, role: req.user.role, actualRole: user.role, actingSpoc: true } });
    return res.status(200).json({ user: publicUser });
  } catch (err) {
    return next(err);
  }
}
