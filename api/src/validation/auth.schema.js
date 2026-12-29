import { z } from 'zod';

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1),
  })
  .strict();

// 29 Dec 2026: same minimum as the password HR sets. bcrypt reads only the first 72 bytes.
export const changePasswordSchema = z
  .object({
    email: z.string({ message: 'Enter your work email.' }).trim().toLowerCase().email('Enter a valid work email.'),
    currentPassword: z.string({ message: 'Enter your current password.' }).min(1, 'Enter your current password.'),
    newPassword: z.string({ message: 'Enter the new password.' }).min(8, 'The new password needs at least 8 characters.')
      .refine((v) => Buffer.byteLength(v) <= 72, 'The new password is too long.'),
  })
  .strict();
