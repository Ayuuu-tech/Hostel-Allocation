import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import { corsAllowed, CorsOriginFn } from './config/cors';
import { CorsIoAdapter } from './live/cors-io.adapter';
import { StorageService } from './storage/storage.service';

/** Shared by main.ts and the integration tests so both run the exact same pipeline. */
export function configureApp(app: INestApplication) {
  const config = app.get(ConfigService);
  app.setGlobalPrefix('api');
  (app as NestExpressApplication).disable('x-powered-by');
  // The API only ever returns JSON (and uploaded images), so nothing it serves may run scripts or be framed.
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  // Bulk allocation sends a whole CSV file as JSON; the default 100 KB is too small for 500 students.
  (app as NestExpressApplication).useBodyParser('json', { limit: '1mb' });
  app.use(cookieParser());
  const allowed = corsAllowed(config.get<string>('FRONTEND_ORIGIN', 'http://localhost:3000'), config.get('NODE_ENV') === 'production');
  const origin: CorsOriginFn = (o, cb) => cb(null, allowed(o));
  app.enableCors({ origin, credentials: true });
  app.useWebSocketAdapter(new CorsIoAdapter(app, origin));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  // Local storage driver: serve uploaded images. The 360° viewer loads them as WebGL textures
  // from the frontend's origin, so they need CORS headers.
  if (config.get('STORAGE_DRIVER') !== 's3') {
    (app as NestExpressApplication).useStaticAssets(app.get(StorageService).uploadDir, {
      prefix: '/uploads/',
      maxAge: '365d',
      immutable: true,
      dotfiles: 'deny',
      index: false,
      setHeaders: (res) => {
        const requester = (res as unknown as { req?: { headers: { origin?: string } } }).req?.headers.origin;
        if (requester && allowed(requester)) res.setHeader('Access-Control-Allow-Origin', requester);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    });
  }
}
