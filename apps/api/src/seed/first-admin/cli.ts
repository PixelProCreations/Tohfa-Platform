#!/usr/bin/env tsx
/**
 * `pnpm --filter @tohfa/api first-admin <env-file>` — create the first Super Admin (BR-28c).
 *
 * The env file is REQUIRED (e.g. ../../.env.shared) so the default database of the root .env is
 * never written by accident. Everything is typed in a terminal; the password is hidden, is never a
 * command argument (it would land in the shell history) and is never printed.
 *
 * `--allow-demo-password` accepts the publicly known seed password. Development databases only:
 * change that password before the API is reachable from outside or holds real data.
 */
/* eslint-disable no-console */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parse } from 'dotenv';
import { describeDatabaseTarget } from '../demo/guard.js';

class Stop extends Error {}

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

function askHidden(question: string): Promise<string> {
  const { stdin } = process;
  // Hide BEFORE the prompt appears: a password pasted the moment it shows would be echoed otherwise.
  stdin.setRawMode(true);
  process.stdout.write(question);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((done, fail) => {
    let typed = '';
    const finish = (settle: () => void): void => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
      settle();
    };
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish(() => done(typed));
        if (char === '\u0003') return finish(() => fail(new Stop('Stopped. Nothing was created.')));
        if (char === '\u007f' || char === '\b') typed = typed.slice(0, -1);
        else if (char >= ' ') typed += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const allowPublishedPassword = process.argv.includes('--allow-demo-password');
  const file = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
  if (file === undefined) throw new Stop('Name the env file of the database, e.g. ../../.env.shared');
  const path = resolve(file);
  if (!existsSync(path)) throw new Stop(`No such file: ${path}`);
  if (!process.stdin.isTTY) throw new Stop('Run this in a terminal: it asks for the password.');
  const env = parse(readFileSync(path));
  if (!env['DATABASE_URL']) throw new Stop('That file has no DATABASE_URL.');
  process.env['DATABASE_URL'] = env['DATABASE_URL'];
  process.env['DATABASE_SSL'] = env['DATABASE_SSL'] ?? 'false';

  // Loaded only now: these read config.ts, which never overrides a variable that is already set.
  const { pool, withTransaction } = await import('../../db/pool.js');
  const { checkPassword, createFirstSuperAdmin, FirstAdminRefused, normaliseMobile, superAdminEverExisted } =
    await import('./firstAdmin.js');
  try {
    console.log(`Database: ${describeDatabaseTarget(env['DATABASE_URL'])}`);
    if (allowPublishedPassword) console.log('The demo password is allowed for this run. Change it before going live.');
    if (await superAdminEverExisted(pool)) {
      throw new Stop('This database already has (or had) a Super Admin. Nothing was created.');
    }

    let fullName = '';
    while (fullName.length < 2) fullName = await ask('Full name: ');
    let mobile: string | null = null;
    while (mobile === null) {
      mobile = normaliseMobile(await ask('Mobile number (10 digits): '));
      if (mobile === null) console.log('That mobile number is not valid. Try again.');
    }
    let password = '';
    for (;;) {
      password = await askHidden('New login password, at least 10 characters (hidden): ');
      const problem = checkPassword(password, allowPublishedPassword);
      if (problem !== null) console.log(`${problem} Try again.`);
      else if ((await askHidden('Type the same password again (hidden): ')) !== password) {
        console.log('The two passwords are different. Try again.');
      } else break;
    }

    console.log(`\nSuper Admin to create: ${fullName}, ${mobile}`);
    if ((await ask('Type YES to create it: ')).toUpperCase() !== 'YES') {
      throw new Stop('Stopped. Nothing was created.');
    }
    const confirmed = { fullName, mobile, password, allowPublishedPassword };
    const { adminCode } = await withTransaction((tx) => createFirstSuperAdmin(tx, confirmed)).catch((error: unknown) => {
      throw error instanceof FirstAdminRefused ? new Stop(`${error.message} Nothing was created.`) : error;
    });
    console.log(`Done. Super Admin ${adminCode} created. Log in with the mobile number and the password you chose.`);
  } finally {
    await pool.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    // Only the message: a stack or a pg error detail could carry the values that were typed.
    console.error(error instanceof Error ? error.message : 'Failed.');
    process.exit(1);
  });
