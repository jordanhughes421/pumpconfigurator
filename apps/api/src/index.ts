import express, { type Express } from 'express';
import cors from 'cors';
import pumpsRouter from './routes/pumps.js';
import materialsRouter from './routes/materials.js';
import certificationsRouter from './routes/certifications.js';
import componentsRouter from './routes/components.js';
import curvesRouter from './routes/curves.js';
import projectsRouter from './routes/projects.js';
import configurationsRouter from './routes/configurations.js';
import motorsRouter from './routes/motors.js';
import baseplatesRouter from './routes/baseplates.js';
import geometryRouter from './routes/geometry.js';
import numberingRouter from './routes/numbering.js';
import priceBooksRouter from './routes/priceBooks.js';
import searchRouter from './routes/search.js';
import quotesRouter from './routes/quotes.js';
import settingsRouter from './routes/settings.js';
import documentsRouter from './routes/documents.js';
import authRouter from './routes/auth.js';
import { requireAuth } from './middleware/auth.js';
import importRouter from './routes/import.js';

const app: Express = express();
const PORT = parseInt(process.env.PORT || process.env.API_PORT || '3001', 10);
const allowedOrigins = (process.env.WEB_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // Requests without an Origin header (curl, health checks, server-to-server)
    // are not browser CORS requests and should be allowed.
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(null, false);
  },
  // Lets the web app read the file name of a download
  exposedHeaders: ['Content-Disposition'],
}));
// Room for a company logo sent as a data URL.
app.use(express.json({ limit: '1mb' }));

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// --- Sign-in and roles: open until the first user exists ---
app.use('/api', requireAuth);
app.use('/api/auth', authRouter);

// --- Routes ---
app.use('/api/pumps', pumpsRouter);
app.use('/api/materials', materialsRouter);
app.use('/api/certifications', certificationsRouter);
app.use('/api/components', componentsRouter);
app.use('/api/curves', curvesRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/configurations', configurationsRouter);
app.use('/api/motors', motorsRouter);
app.use('/api/baseplates', baseplatesRouter);
app.use('/api/geometry', geometryRouter);
app.use('/api/numbering', numberingRouter);
app.use('/api/price-books', priceBooksRouter);
app.use('/api/search', searchRouter);
app.use('/api/quotes', quotesRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/documents', documentsRouter);
// Uploads arrive as application/octet-stream, which the JSON parser leaves alone
app.use('/api/import', importRouter);

// --- Error handling middleware ---
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Magnum Opus API running on port ${PORT}`);
});

export default app;
