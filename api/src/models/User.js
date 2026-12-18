import mongoose from 'mongoose';
import { ROLE_KEYS } from '../config/roles.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      required: true,
      index: true,
      enum: ROLE_KEYS,
      default: 'founding_director',
    },
    isActive: { type: Boolean, default: true },
    // 07 Dec 2026: sessions issued before this time are rejected (sign out everywhere).
    sessionsValidAfter: { type: Date },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    // 18 Dec 2026: may sign in through the public URL. Everyone else is office-network only
    // once RESTRICT_PUBLIC_ENTRY is on. Superuser / client / architect are exempt by role.
    publicAccess: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const User =
  mongoose.models.User ?? mongoose.model('User', userSchema);
