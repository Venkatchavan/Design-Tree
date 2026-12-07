import { Router } from 'express';
import { forgetSessionUser, requireAuth } from '../middlewares/auth.js';
import { User } from '../models/User.js';
import { requireUserAdmin } from '../middlewares/requireRole.js';
import {
  createPortalUser,
  createUser,
  listUsers,
  updateUser,
} from '../controllers/users.controller.js';

const router = Router();

router.use(requireAuth, requireUserAdmin());
router.get('/', listUsers);
router.post('/', createUser);
// External portal logins (client / architect) — never linked to employees.
router.post('/portal', createPortalUser);
router.patch('/:id', updateUser);
// 07 Dec 2026: sign a login out on every device (shared PCs still holding an old
// session). Their next request goes back to the sign-in page.
router.post('/:id/sign-out-everywhere', async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(req.params.id, { $set: { sessionsValidAfter: new Date() } }, { new: true }).select('name email').lean();
    if (!user) return res.status(404).json({ message: 'User not found.' });
    forgetSessionUser(req.params.id);
    return res.json({ message: `${user.name ?? user.email} is signed out on every device.` });
  } catch (err) {
    return next(err);
  }
});

export default router;
