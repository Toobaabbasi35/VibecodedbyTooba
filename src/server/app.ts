import express from 'express';
import { adminRouter } from './routes/admin.ts';
import { authRouter } from './routes/auth.ts';
import { bookingsRouter } from './routes/bookings.ts';
import { financeRouter } from './routes/finance.ts';
import { inventoryRouter } from './routes/inventory.ts';
import { menuRouter } from './routes/menu.ts';
import { posRouter } from './routes/pos.ts';
import { publicRouter } from './routes/public.ts';

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'movenpick-restaurant-api' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/pos', posRouter);
  app.use('/api/menu', menuRouter);
  app.use('/api/inventory', inventoryRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}
