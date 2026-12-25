import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

import { connectDb } from './lib/db.js';
import { seedSuperAdmin } from './lib/seedSuperAdmin.js';
import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import taskRoutes from './routes/tasks.js';
import organizationRoutes from './routes/organizations.js';
import groupRoutes from './routes/groups.js';
import ticketRoutes from './routes/tickets.js';
import notificationRoutes from './routes/notifications.js';


dotenv.config();

const app = express();

const defaultCorsOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://frontend-production-2948.up.railway.app',
  'https://team-task-manager-es69.onrender.com',
];

// Merge env-provided origins with local dev origins.
// This avoids browser "failed to fetch" during auth when running frontend locally
// but CORS_ORIGIN is set to a production URL.
const corsOrigins = Array.from(
  new Set(
    `${process.env.CORS_ORIGIN ?? ''},${defaultCorsOrigins.join(',')}`
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  )
);

app.use(cors({
  origin(origin, callback) {
    if (!origin || corsOrigins.includes('*') || corsOrigins.includes(origin) || origin.endsWith('.onrender.com')) {
      callback(null, true);
      return;
    }

    callback(new Error(`CORS origin not allowed: ${origin}`));
  },
  credentials: true,
}));
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/', (_req, res) => {
  res.json({
    name: 'Team Task Manager API',
    ok: true,
    endpoints: {
      health: '/health',
      auth: '/api/auth',
      projects: '/api/projects',
      tasks: '/api/tasks',
      organizations: '/api/organizations',
      groups: '/api/groups',
      tickets: '/api/tickets',
      notifications: '/api/notifications',
    },
  });
});

let dbReady = false;

// Basic db-aware middleware so API stays alive for demo even if Mongo is down
app.use((req, res, next) => {
  if (req.path.startsWith('/api/') && !dbReady) {
    return res.status(503).json({ message: 'Database unavailable' });
  }
  return next();
});

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/notifications', notificationRoutes);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // eslint-disable-next-line no-console
  console.error('Unhandled API error', err);
  return res.status(500).json({ message: 'Internal server error' });
});


const port = Number(process.env.PORT ?? 5000);

connectDb()
  .then(async () => {
    dbReady = true;
    try {
      await seedSuperAdmin();
    } catch (seedErr) {
      // eslint-disable-next-line no-console
      console.error('Super Admin seed error:', seedErr);
    }
    app.listen(port, '0.0.0.0', () => {
      // eslint-disable-next-line no-console
      console.log(`API listening on port ${port}`);
    });
  })
  .catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.error('DB connection failed', err);

    app.listen(port, '0.0.0.0', () => {
      // eslint-disable-next-line no-console
      console.log(`API listening on port ${port} (DB not ready)`);
    });
  });


