import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import * as dotenv from 'dotenv';
import { ensureSystemDefaults } from './src/server/bootstrap.ts';
import authRoutes from './src/server/routes/authRoutes.ts';
import ctvRoutes from './src/server/routes/ctvRoutes.ts';
import adminRoutes from './src/server/routes/adminRoutes.ts';

dotenv.config();

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '5mb' }));

  // Ensure default statuses & singleton settings exist lazily on first request
  app.use('/api', async (_req, res, next) => {
    try {
      await ensureSystemDefaults();
      next();
    } catch (err) {
      console.error('System bootstrap error:', err);
      res.status(500).json({ error: 'Hệ thống đang khởi tạo cơ sở dữ liệu, vui lòng thử lại.' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'CTV DATA NGUYÊN' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/ctv', ctvRoutes);
  app.use('/api/admin', adminRoutes);

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env['PORT'] || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CTV DATA NGUYÊN server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
