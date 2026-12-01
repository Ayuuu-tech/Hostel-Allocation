import fs from 'node:fs';
import path from 'node:path';
import { config, parse } from 'dotenv';

const ENV_FILE = path.resolve(__dirname, '../../.env');

/** Loads the root .env and points DATABASE_URL at the test database. */
export function useTestDatabase() {
  config({ path: ENV_FILE, quiet: true });
  const devUrl = fs.existsSync(ENV_FILE) ? parse(fs.readFileSync(ENV_FILE)).DATABASE_URL : undefined;
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) throw new Error('DATABASE_URL_TEST is not set (see .env.example)');
  if (testUrl === devUrl) throw new Error('DATABASE_URL_TEST must differ from DATABASE_URL so tests never write to dev data');
  process.env.DATABASE_URL = testUrl;
}
