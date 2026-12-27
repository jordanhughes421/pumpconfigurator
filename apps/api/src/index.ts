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
import drivesRouter from './routes/drives.js';
import pumpTypesRouter from './routes/pumpTypes.js';
import baseplatesRouter from './routes/baseplates.js';
import geometryRouter from './routes/geometry.js';
import numberingRouter from './routes/numbering.js';
import priceBooksRouter from './routes/priceBooks.js';
import searchRouter from './routes/search.js';
import quotesRouter from './routes/quotes.js';
import ordersRouter from './routes/orders.js';
import specialRequestsRouter from './routes/specialRequests.js';
import settingsRouter from './routes/settings.js';
import documentsRouter from './routes/documents.js';
import authRouter from './routes/auth.js';
import { requireAuth } from './middleware/auth.js';
import { refuseEditConflicts } from './middleware/editConflicts.js';
import importRouter from './routes/import.js';
import errorsRouter from './routes/errors.js';
import publicRouter from './routes/public.js';
import demoRouter from './routes/demo.js';
import { knownDatabaseError, recordError, routePattern } from './services/errorMonitor.js';
import { ModelPartError } from './services/modelParts.js';
import { checkMail } from './services/email.js';
import { systemPrisma } from './lib/prisma.js';

const app: Express = express();
// Render puts a proxy in front of the service, so every request arrives from the proxy's
// address. Trusting that one hop makes req.ip the visitor's address, which the rate limits
// on customer links, error reports and sign-in key on; without it all visitors share one
// limit. TRUST_PROXY overrides the number of hops (0 when nothing sits in front).
const trustHops = process.env.TRUST_PROXY !== undefined ? Number(process.env.TRUST_PROXY) : process.env.RENDER ? 1 : 0;
if (Number.isInteger(trustHops) && trustHops > 0) app.set('trust proxy', trustHops);
// Do not advertise the framework
app.disable('x-powered-by');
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

// --- Sign-in, roles and the company each request works for ---
app.use('/api', requireAuth);
app.use('/api/auth', authRouter);
// A save over a value someone else changed in the meantime is refused
app.use('/api', refuseEditConflicts);

// --- Routes ---
app.use('/api/pumps', pumpsRouter);
app.use('/api/materials', materialsRouter);
app.use('/api/certifications', certificationsRouter);
app.use('/api/components', componentsRouter);
app.use('/api/curves', curvesRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/configurations', configurationsRouter);
app.use('/api/motors', motorsRouter);
app.use('/api/drives', drivesRouter);
app.use('/api/pump-types', pumpTypesRouter);
app.use('/api/baseplates', baseplatesRouter);
app.use('/api/geometry', geometryRouter);
app.use('/api/numbering', numberingRouter);
app.use('/api/price-books', priceBooksRouter);
app.use('/api/search', searchRouter);
app.use('/api/quotes', quotesRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/special-requests', specialRequestsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/documents', documentsRouter);
// Uploads arrive as application/octet-stream, which the JSON parser leaves alone
app.use('/api/import', importRouter);
app.use('/api/errors', errorsRouter);
app.use('/api/public', publicRouter);
app.use('/api/demo', demoRouter);

// --- Error handling middleware ---
app.use((err: Error & { status?: number; statusCode?: number; type?: string }, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // An expected refusal from a service carries its own plain message
  if (err instanceof ModelPartError) {
    if (!res.headersSent) res.status(err.status).json({ error: err.message });
    return;
  }
  // A record that is missing, already exists or is still in use is the client's
  // request, not a fault of the app
  const known = knownDatabaseError(err);
  if (known) {
    if (!res.headersSent) res.status(known.status).json({ error: known.message });
    return;
  }
  // A request the client got wrong (bad JSON, body too large) is not a fault of the app
  const clientStatus = err.status ?? err.statusCode;
  if (clientStatus && clientStatus >= 400 && clientStatus < 500) {
    res.status(clientStatus).json({ error: err.type === 'entity.too.large' ? 'That is too large to send.' : 'The request could not be read.' });
    return;
  }
  console.error('Unhandled error:', err.message);
  void recordError({
    source: 'api',
    message: err.message || 'Internal server error',
    stack: err.stack ?? null,
    location: `${req.method} ${routePattern(req.originalUrl)}`,
    userAgent: req.headers['user-agent'] ?? null,
    userName: req.user?.name ?? null,
  });
  if (res.headersSent) return;
  // The details (database messages, internal names) are recorded above, not sent to the browser
  res.status(500).json({ error: 'Something went wrong on the server. It has been recorded.' });
});

// Failures outside a request: record them, and after an uncaught exception stop so
// the host restarts the service in a clean state.
process.on('unhandledRejection', reason => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  console.error('Unhandled rejection:', err.message);
  void recordError({ source: 'api', message: err.message, stack: err.stack ?? null, location: 'background task' });
});
process.on('uncaughtException', err => {
  console.error('Uncaught exception:', err);
  const exit = () => process.exit(1);
  setTimeout(exit, 3000).unref();
  void recordError({ source: 'api', message: err.message, stack: err.stack ?? null, location: 'uncaught exception' }).then(exit, exit);
});

const server = app.listen(PORT, () => {
  console.log(`Magnum Opus API running on port ${PORT}`);
  void checkMail();
});

// A deploy stops the old instance with SIGTERM: finish the requests in flight and
// close the database connections before leaving.
process.on('SIGTERM', () => {
  setTimeout(() => process.exit(0), 10_000).unref();
  server.close(() => { void systemPrisma.$disconnect().finally(() => process.exit(0)); });
});

export default app;
