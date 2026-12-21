/**
 * Demo seed orchestrator. `pnpm seed:demo` (cli.ts) and the stage tests both call runDemoSeed.
 *
 * Adding a stage: write `stageB.ts` exporting a `DemoStage` (see context.ts) whose `run` checks
 * before it writes, so a re-run writes nothing; append it to DEMO_STAGES; add its tests next to
 * demoSeed.db.test.ts. Stages run in array order and may read what earlier stages made (e.g.
 * `stageAFarmerRefs`). Money and stock move only through the services that write the ledgers,
 * with `demoIdempotencyKey(stage, entity)` as the Idempotency-Key.
 */
import type { Executor } from '../../db/pool.js';
import type { DemoSeedContext, DemoStage } from './context.js';
import { stageA } from './stageA.js';
import { stageB } from './stageB.js';
import { stageC } from './stageC.js';
import { stageD } from './stageD.js';
import { stageE } from './stageE.js';
import { stageF } from './stageF.js';

export const DEMO_STAGES: readonly DemoStage[] = [stageA, stageB, stageC, stageD, stageE, stageF];

export interface RunDemoSeedOptions {
  /** Stage keys to run; default all, in order. */
  stages?: readonly string[];
  log?: (message: string) => void;
}

export async function runDemoSeed(db: Executor, options: RunDemoSeedOptions = {}): Promise<string[]> {
  // eslint-disable-next-line no-console
  const log = options.log ?? ((message: string) => console.log(message));
  const wanted = options.stages;
  const unknown = (wanted ?? []).filter((key) => !DEMO_STAGES.some((stage) => stage.key === key));
  if (unknown.length > 0) throw new Error(`demo seed: unknown stage(s) ${unknown.join(', ')}`);

  const ctx: DemoSeedContext = { db, log };
  const ran: string[] = [];
  for (const stage of DEMO_STAGES) {
    if (wanted !== undefined && !wanted.includes(stage.key)) continue;
    log(`stage ${stage.key}: ${stage.title}`);
    await stage.run(ctx);
    ran.push(stage.key);
  }
  return ran;
}

export { stageA, stageAFarmerRefs, demoVerifierUserId } from './stageA.js';
export { stageB } from './stageB.js';
export { stageC } from './stageC.js';
export { stageD } from './stageD.js';
export { stageE } from './stageE.js';
export { stageF } from './stageF.js';
export { demoId, demoIdempotencyKey } from './ids.js';
export type { DemoSeedContext, DemoStage } from './context.js';
