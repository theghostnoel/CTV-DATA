import express from 'express';
import { ensureSystemDefaults } from './bootstrap.ts';
import authRoutes from './routes/authRoutes.ts';
import ctvRoutes from './routes/ctvRoutes.ts';
import adminRoutes from './routes/adminRoutes.ts';

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'CTV DATA NGUYỄN' });
  });

  app.use('/api', async (_req, res, next) => {
    try {
      await ensureSystemDefaults();
      next();
    } catch (err) {
      console.error('System bootstrap error:', err);
      const message =
        err instanceof Error && err.message.includes('PostgreSQL')
          ? err.message
          : 'Hệ thống đang khởi tạo cơ sở dữ liệu, vui lòng kiểm tra cấu hình PostgreSQL.';
      res.status(500).json({ error: message });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/ctv', ctvRoutes);
  app.use('/api/admin', adminRoutes);

  return app;
}
