import { Router } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { activityLogs, requests, users } from '../../db/schema.ts';
import {
  clearSessionCookie,
  hashPassword,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../security.ts';
import {
  isSuperAdminEmail,
  isSuperAdminPasswordClaimed,
  SUPER_ADMIN_EMAIL,
} from '../bootstrap.ts';
import {
  requireIdentity,
  requireRegisteredUser,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { syncCtvRegistrationToSheets } from '../sheets.ts';

const router = Router();

function sanitizeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    zaloName: u.zaloName,
    phone: u.phone,
    role: u.role,
    status: u.status,
    ctvStt: u.ctvStt,
    ctvCode: u.ctvCode,
    joinedAt: u.joinedAt,
    createdAt: u.createdAt,
  };
}

// Public bootstrap creation is permanently disabled
router.get('/bootstrap-status', (_req, res) => {
  res.json({ needsAdminSetup: false });
});

router.post('/bootstrap-admin', (_req, res) => {
  res.status(403).json({
    error: 'Chức năng tạo Admin công khai đã bị vô hiệu hóa.',
  });
});

// Check whether the fixed Super Admin still needs initial password claim in a fresh env
router.get('/admin-status', async (_req, res) => {
  try {
    const claimed = await isSuperAdminPasswordClaimed();
    res.json({ needsPasswordClaim: !claimed });
  } catch (err) {
    console.error('Admin status error:', err);
    res.status(500).json({ error: 'Không thể kiểm tra trạng thái quản trị.' });
  }
});

// Dedicated Super Admin Login (only SUPER_ADMIN_EMAIL allowed)
router.post('/admin-login', async (req, res) => {
  try {
    const { email, password } = req.body as Record<string, string>;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Vui lòng nhập Email và Mật khẩu quản trị viên.' });
      return;
    }

    if (!isSuperAdminEmail(cleanEmail)) {
      res.status(403).json({
        error: 'Tài khoản này không có quyền đăng nhập Quản trị viên.',
      });
      return;
    }

    const found = await db
      .select()
      .from(users)
      .where(eq(sql`LOWER(${users.email})`, SUPER_ADMIN_EMAIL))
      .limit(1);
    const adminUser = found[0];
    if (!adminUser) {
      res.status(401).json({ error: 'Không tìm thấy tài khoản Quản trị viên.' });
      return;
    }

    const envPass = process.env['ADMIN_INITIAL_PASSWORD']?.trim();
    let valid = false;
    if (adminUser.passwordHash && verifyPassword(password, adminUser.passwordHash)) {
      valid = true;
    } else if (envPass && password === envPass) {
      valid = true;
      await db
        .update(users)
        .set({ passwordHash: hashPassword(envPass), updatedAt: new Date() })
        .where(eq(users.id, adminUser.id));
    }

    if (!valid) {
      res.status(401).json({ error: 'Email hoặc mật khẩu quản trị viên không chính xác.' });
      return;
    }

    await db.insert(activityLogs).values({
      actorUserId: adminUser.id,
      actorName: adminUser.fullName,
      actorRole: 'admin',
      action: 'admin_login',
      detail: `Super Admin đăng nhập hệ thống (${adminUser.email}).`,
    });

    const token = signSessionToken(adminUser.id, adminUser.email);
    setSessionCookie(res, token);
    res.json({ user: sanitizeUser(adminUser) });
  } catch (err) {
    console.error('Admin login error:', err);
    res.status(500).json({ error: 'Lỗi đăng nhập quản trị viên.' });
  }
});

// One-time Super Admin password claim (only active if ADMIN_INITIAL_PASSWORD is unset AND no hash in DB)
router.post('/admin-claim', async (req, res) => {
  try {
    const claimed = await isSuperAdminPasswordClaimed();
    if (claimed) {
      res.status(403).json({ error: 'Mật khẩu Super Admin đã được thiết lập.' });
      return;
    }
    const { email, password } = req.body as Record<string, string>;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isSuperAdminEmail(cleanEmail)) {
      res.status(403).json({ error: 'Chỉ tài khoản Super Admin cố định mới được thiết lập.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        passwordHash: hashPassword(password),
        role: 'admin',
        status: 'active',
        updatedAt: new Date(),
      })
      .where(eq(sql`LOWER(${users.email})`, SUPER_ADMIN_EMAIL))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Không tìm thấy hồ sơ Super Admin.' });
      return;
    }

    await db.insert(activityLogs).values({
      actorUserId: updated.id,
      actorName: updated.fullName,
      actorRole: 'admin',
      action: 'admin_password_claim',
      detail: `Thiết lập mật khẩu Super Admin lần đầu cho ${updated.email}.`,
    });

    const token = signSessionToken(updated.id, updated.email);
    setSessionCookie(res, token);
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    console.error('Admin claim error:', err);
    res.status(500).json({ error: 'Không thể thiết lập mật khẩu Super Admin.' });
  }
});

// CTV Registration via Gmail & Password (strictly creates role: 'ctv', status: 'pending')
router.post('/register', async (req, res) => {
  try {
    const { fullName, email, zaloName, phone, password } = req.body as Record<string, string>;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!fullName?.trim() || !cleanEmail || !zaloName?.trim()) {
      res.status(400).json({
        error: 'Vui lòng nhập đầy đủ Họ tên, Gmail và Tên Zalo.',
      });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Địa chỉ Gmail không hợp lệ.' });
      return;
    }
    if (isSuperAdminEmail(cleanEmail)) {
      res.status(403).json({ error: 'Gmail này không thể dùng để đăng ký CTV.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
      return;
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`LOWER(${users.email})`, cleanEmail));
    if (existing[0]) {
      res.status(409).json({ error: 'Gmail này đã được đăng ký trong hệ thống.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const [created] = await db
      .insert(users)
      .values({
        email: cleanEmail,
        passwordHash,
        fullName: fullName.trim(),
        zaloName: zaloName.trim(),
        phone: (phone || '').trim() || null,
        role: 'ctv',
        status: 'pending',
      })
      .returning();

    await db.insert(activityLogs).values({
      actorUserId: created.id,
      actorName: created.fullName,
      actorRole: 'ctv',
      targetUserId: created.id,
      action: 'ctv_register',
      detail: `CTV mới đăng ký (Gmail & mật khẩu): ${created.fullName} (${created.email}) - Chờ Admin duyệt.`,
    });

    void syncCtvRegistrationToSheets(created);

    const token = signSessionToken(created.id, created.email);
    setSessionCookie(res, token);
    res.status(201).json({
      user: sanitizeUser(created),
      message: 'Đăng ký thành công! Vui lòng chờ Admin phê duyệt tài khoản.',
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Không thể hoàn tất đăng ký. Vui lòng thử lại.' });
  }
});

// Standard Login (CTV or Super Admin if password matches)
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body as Record<string, string>;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Vui lòng nhập Gmail và Mật khẩu.' });
      return;
    }

    const found = await db
      .select()
      .from(users)
      .where(eq(sql`LOWER(${users.email})`, cleanEmail))
      .limit(1);
    const user = found[0];
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Gmail hoặc mật khẩu không chính xác.' });
      return;
    }

    await db.insert(activityLogs).values({
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'login',
      detail: `${user.role === 'admin' ? 'Admin' : 'CTV'} đăng nhập bằng Gmail & mật khẩu (${user.email}).`,
    });

    const token = signSessionToken(user.id, user.email);
    setSessionCookie(res, token);
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Lỗi đăng nhập. Vui lòng thử lại.' });
  }
});

// Google OAuth Sync & Quick Registration (never auto-creates Admin except fixed SUPER_ADMIN_EMAIL)
router.post('/google-sync', requireIdentity, async (req: AuthRequest, res) => {
  try {
    const decoded = req.firebaseDecoded;
    if (!decoded || !decoded.email) {
      res.status(400).json({ error: 'Thiếu thông tin xác thực Google.' });
      return;
    }

    const cleanEmail = decoded.email.toLowerCase();
    const { zaloName, phone, fullName } = (req.body || {}) as Record<string, string>;

    let user = req.currentUser;
    if (!user) {
      const byEmail = await db
        .select()
        .from(users)
        .where(eq(sql`LOWER(${users.email})`, cleanEmail))
        .limit(1);
      user = byEmail[0];
    }

    // Existing account found (registered earlier with Gmail+password or Google) -> safe account linking
    if (user) {
      if (!user.uid || user.uid !== decoded.uid) {
        const [updated] = await db
          .update(users)
          .set({ uid: decoded.uid, updatedAt: new Date() })
          .where(eq(users.id, user.id))
          .returning();
        user = updated;
      }

      await db.insert(activityLogs).values({
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'login_google',
        detail: `${user.role === 'admin' ? 'Admin' : 'CTV'} xác thực qua Google (${user.email}).`,
      });

      res.json({ user: sanitizeUser(user), linked: true });
      return;
    }

    // Only the fixed Super Admin email can hold admin role
    if (isSuperAdminEmail(cleanEmail)) {
      const [createdAdmin] = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email: SUPER_ADMIN_EMAIL,
          fullName: (fullName || decoded.name || 'Super Admin').trim(),
          zaloName: (zaloName || decoded.name || 'Super Admin').trim(),
          phone: (phone || '').trim() || null,
          role: 'admin',
          status: 'active',
          joinedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.email,
          set: { uid: decoded.uid, role: 'admin', status: 'active', updatedAt: new Date() },
        })
        .returning();

      res.json({ user: sanitizeUser(createdAdmin) });
      return;
    }

    // New CTV completing Google registration (Full name + Zalo name + optional phone, NO password required)
    if (zaloName?.trim() && fullName?.trim()) {
      const [createdCtv] = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email: cleanEmail,
          fullName: fullName.trim(),
          zaloName: zaloName.trim(),
          phone: (phone || '').trim() || null,
          role: 'ctv',
          status: 'pending',
        })
        .returning();

      await db.insert(activityLogs).values({
        actorUserId: createdCtv.id,
        actorName: createdCtv.fullName,
        actorRole: 'ctv',
        targetUserId: createdCtv.id,
        action: 'ctv_register_google',
        detail: `CTV mới đăng ký nhanh bằng Google: ${createdCtv.fullName} (${createdCtv.email}) - Chờ Admin duyệt.`,
      });

      void syncCtvRegistrationToSheets(createdCtv);

      res.status(201).json({
        user: sanitizeUser(createdCtv),
        message: 'Đăng ký thành công! Vui lòng chờ Admin phê duyệt tài khoản.',
      });
      return;
    }

    res.json({
      needsRegistration: true,
      email: cleanEmail,
      suggestedName: decoded.name || '',
    });
  } catch (err) {
    console.error('Google sync error:', err);
    res.status(500).json({ error: 'Không thể đồng bộ tài khoản Google.' });
  }
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireIdentity, async (req: AuthRequest, res) => {
  try {
    if (!req.currentUser) {
      res.status(404).json({ error: 'Chưa có hồ sơ người dùng.' });
      return;
    }
    const unreadRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(requests)
      .where(
        sql`${requests.ctvId} = ${req.currentUser.id} AND ${requests.ctvSeenResponse} = false`,
      );
    res.json({
      user: sanitizeUser(req.currentUser),
      unreadNotifications: unreadRes[0]?.count ?? 0,
    });
  } catch (err) {
    console.error('GET /me error:', err);
    res.status(500).json({ error: 'Không thể tải thông tin tài khoản.' });
  }
});

router.patch('/profile', requireRegisteredUser, async (req: AuthRequest, res) => {
  try {
    const current = req.currentUser!;
    const { fullName, zaloName, phone, currentPassword, newPassword } = req.body as Record<
      string,
      string
    >;

    if (!fullName?.trim() || !zaloName?.trim()) {
      res.status(400).json({ error: 'Họ tên và Tên Zalo không được để trống.' });
      return;
    }

    let nextPasswordHash = current.passwordHash;
    if (newPassword) {
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
        return;
      }
      if (current.passwordHash) {
        if (!currentPassword || !verifyPassword(currentPassword, current.passwordHash)) {
          res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
          return;
        }
      }
      nextPasswordHash = hashPassword(newPassword);
    }

    const [updated] = await db
      .update(users)
      .set({
        fullName: fullName.trim(),
        zaloName: zaloName.trim(),
        phone: (phone || '').trim() || null,
        passwordHash: nextPasswordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();

    await db.insert(activityLogs).values({
      actorUserId: current.id,
      actorName: updated.fullName,
      actorRole: current.role,
      action: 'update_profile',
      detail: `${current.role === 'admin' ? 'Admin' : 'CTV'} cập nhật thông tin cá nhân.`,
    });

    res.json({ user: sanitizeUser(updated), message: 'Đã cập nhật thông tin cá nhân.' });
  } catch (err) {
    console.error('PATCH /profile error:', err);
    res.status(500).json({ error: 'Không thể cập nhật thông tin cá nhân.' });
  }
});

export default router;
