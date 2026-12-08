import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AppModule } from './app.module.js';
import { config } from './config.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
  app.set('trust proxy', 1);
  app.useBodyParser('json', { limit: '512kb' });

  // Em produção o mesmo processo entrega o build do React (uma imagem só, uma porta só).
  const clientDir = config.clientDir ? resolve(config.clientDir) : '';
  if (clientDir && existsSync(join(clientDir, 'index.html'))) {
    app.useStaticAssets(clientDir, {
      index: false,
      setHeaders: (res, path) => {
        res.setHeader(
          'Cache-Control',
          path.includes(`${join(clientDir, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
        );
      },
    });
    const indexHtml = join(clientDir, 'index.html');
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/socket.io') || req.path === '/healthz') {
        return next();
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  await app.listen(config.port, '0.0.0.0');
  const log = new Logger('Hoot');
  log.log(`Ouvindo na porta ${config.port}`);
  if (!config.adminPin) log.warn('HOOT_PIN vazio: qualquer pessoa pode criar quizzes e apresentar. Defina um PIN em produção.');
}

void bootstrap();
