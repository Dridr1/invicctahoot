import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

/** SQLite em arquivo dentro de DATA_DIR (volume do Coolify). Guarda quizzes e partidas em andamento. */
@Injectable()
export class DbService implements OnApplicationShutdown {
  private readonly log = new Logger('Db');
  readonly db: DatabaseSync;

  constructor() {
    const file = config.dataDir === ':memory:' ? ':memory:' : join(config.dataDir, 'hoot.db');
    if (file !== ':memory:') mkdirSync(config.dataDir, { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS games (
        code TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    this.log.log(`Banco em ${file}`);
  }

  // Depois de o Nest fechar o HTTP e o Socket.IO: nada mais escreve no banco.
  onApplicationShutdown() {
    this.db.close();
  }
}
