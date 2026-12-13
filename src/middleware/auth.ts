import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import {
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySameOriginForCookieMutation,
  verifySessionToken,
} from '../server/security.ts';
import { isSuperAdminEmail } from '../server/bootstrap.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  currentUser?: DbUser;
  firebaseDecoded?: {
    uid: string;
    email: string;
    name?: string;
  };
}

export const requireIdentity = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
      return;
    }
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      req.firebaseDecoded = {
        uid: decoded.uid,
        email: (decoded.email || '').toLowerCase(),
        name: decoded.name,
      };
      const found = await db
        .select()
        .from(users)
        .where(eq(users.uid, decoded.uid));
      if (found[0]) {
        req.currentUser = found[0];
      } else if (decoded.email) {
        const byEmail = await db
          .select()
          .from(users)
          .where(eq(users.email, decoded.email.toLowerCase()));
        if (byEmail[0]) {
          req.currentUser = byEmail[0];
        }
      }
      next();
      return;
    } catch (error) {
      console.error('Firebase token verification error:', error);
      res.status(401).json({ error: 'Token xác thực Google đã hết hạn hoặc không hợp lệ.' });
      return;
    }
  }

  // Fallback: HttpOnly signed session cookie (for email/password accounts)
  const cookies = parseCookies(req);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (!rawCookie) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    return;
  }

  if (!verifySameOriginForCookieMutation(req)) {
    res.status(403).json({ error: 'Yêu cầu không hợp lệ (Origin mismatch).' });
    return;
  }

  const payload = verifySessionToken(rawCookie);
  if (!payload) {
    res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' });
    return;
  }

  const found = await db
    .select()
    .from(users)
    .where(eq(users.id, payload.userId));
  if (!found[0]) {
    res.status(401).json({ error: 'Tài khoản không tồn tại.' });
    return;
  }
  req.currentUser = found[0];
  next();
};

export const requireRegisteredUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  await requireIdentity(req, res, async () => {
    if (!req.currentUser) {
      res.status(403).json({ error: 'Tài khoản chưa hoàn tất đăng ký CTV.' });
      return;
    }
    next();
  });
};

export const requireActiveUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  await requireRegisteredUser(req, res, async () => {
    const user = req.currentUser!;
    if (user.status === 'pending') {
      res.status(403).json({ error: 'Tài khoản của bạn đang CHỜ ADMIN DUYỆT.' });
      return;
    }
    if (user.status === 'locked') {
      res.status(403).json({ error: 'Tài khoản của bạn đã bị KHÓA bởi Admin.' });
      return;
    }
    if (user.status === 'rejected') {
      res.status(403).json({ error: 'Yêu cầu đăng ký tài khoản đã bị từ chối.' });
      return;
    }
    if (user.status !== 'active') {
      res.status(403).json({ error: 'Tài khoản chưa được kích hoạt.' });
      return;
    }
    next();
  });
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  await requireActiveUser(req, res, async () => {
    if (
      req.currentUser?.role !== 'admin' ||
      !isSuperAdminEmail(req.currentUser.email)
    ) {
      res.status(403).json({ error: 'Bạn không có quyền truy cập trang Quản trị viên.' });
      return;
    }
    next();
  });
};
