/**
 * Demo-communities seed (dev only, BR-270 demo data): creates two plain demo communities and puts
 * the standalone published learning groups into them, so the farmer app's community screen
 * (GET /farmers/me/learning/communities) has something to show on a dev database.
 * `pnpm --filter @tohfa/api seed:demo-communities` (cli.ts) and demoCommunitiesSeed.db.test.ts
 * both call runDemoCommunitiesSeed.
 *
 * FILL ONLY WHAT IS EMPTY.
 *   - A demo community is created only when no non-deleted community has its exact name. An
 *     existing one (an earlier run's, or an admin's) is reused, never edited.
 *   - Groups are put only into a demo community that is active and holds NO group yet, and only
 *     groups that are standalone (`community_id IS NULL`) and published (not archived). A group
 *     that already has a community is never moved. With two empty demo communities the groups are
 *     dealt out in turn (oldest first), so two groups end up one in each.
 *   - A re-run therefore writes nothing: both communities exist and are no longer empty.
 *
 * Writes go through the same repo functions the admin endpoints use
 * (communitiesRepo.createCommunity, learningHubRepo.updateGroup). The whole run is one
 * transaction, serialised by an advisory lock so two runs cannot both create the communities.
 * Every row it writes gets one audit_log row in that same transaction (actor SYSTEM), the way the
 * admin service audits its own writes; a run that changes nothing writes nothing, audit included.
 */
import { writeAuditLog } from '../../audit/auditLog.js';
import { withTransaction, type Executor } from '../../db/pool.js';
import { communitiesRepo } from '../../modules/communities/communities.repo.js';
import { learningHubRepo } from '../../modules/learning-hub/learning-hub.repo.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export const DEMO_COMMUNITY_CREATE_AUDIT_ACTION = 'community.seed_demo_communities.create';
export const DEMO_GROUP_ATTACH_AUDIT_ACTION = 'learning.group.seed_demo_communities.attach';

export interface DemoCommunitySpec {
  name: string;
  description: string;
  category: string;
}

/** Plain names and descriptions; no claims about certification, yields or members. */
export const DEMO_COMMUNITIES: readonly DemoCommunitySpec[] = [
  {
    name: 'Nilgiris Organic Growers',
    description: 'A place for organic growers in the Nilgiris to share their learning groups.',
    category: 'Organic farming',
  },
  {
    name: 'Nilgiris Tea Growers',
    description: 'Learning groups for tea growers and smallholders in the Nilgiris.',
    category: 'Vegetables',
  },
];

export interface DemoCommunitiesSeedReport {
  /** Communities this run created (a re-run: []). */
  created: string[];
  /** Demo communities that already existed and were reused untouched. */
  reused: string[];
  /** Per community name, the group ids this run put into it. */
  attached: Record<string, string[]>;
  /** Demo communities that were not filled, and why. */
  skipped: Array<{ name: string; reason: string }>;
}

export interface RunDemoCommunitiesSeedOptions {
  /** The transaction runner; default withTransaction (tests pass a savepoint runner). */
  runTx?: TransactionRunner;
  log?: (message: string) => void;
}

interface ExistingCommunity {
  id: string;
  is_archived: boolean;
  archived_at: string | null;
  group_count: number;
}

export async function runDemoCommunitiesSeed(options: RunDemoCommunitiesSeedOptions = {}): Promise<DemoCommunitiesSeedReport> {
  // eslint-disable-next-line no-console
  const log = options.log ?? ((message: string) => console.log(message));
  const runTx: TransactionRunner = options.runTx ?? withTransaction;
  const report: DemoCommunitiesSeedReport = { created: [], reused: [], attached: {}, skipped: [] };

  await runTx(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('seed:demo-communities'))`);

    // 1. Make sure both communities exist; note which ones are active and still empty.
    const fillable: Array<{ id: string; name: string }> = [];
    for (const spec of DEMO_COMMUNITIES) {
      const found = await tx.query<ExistingCommunity>(
        `SELECT c.id, c.is_archived, c.archived_at,
                (SELECT count(*)::int FROM learning_groups g WHERE g.community_id = c.id) AS group_count
           FROM communities c
          WHERE c.name = $1 AND c.deleted_at IS NULL
          ORDER BY c.created_at ASC, c.id ASC
          LIMIT 1`,
        [spec.name],
      );
      const existing = found.rows[0];
      if (existing === undefined) {
        const created = await communitiesRepo.createCommunity(
          tx,
          { name: spec.name, description: spec.description, category: spec.category, rules: null },
          null,
        );
        await writeAuditLog(tx, {
          actorId: null,
          actorType: 'SYSTEM',
          actionCode: DEMO_COMMUNITY_CREATE_AUDIT_ACTION,
          entityType: 'community',
          entityId: created.id,
          after: created,
        });
        report.created.push(spec.name);
        fillable.push({ id: created.id, name: spec.name });
        continue;
      }
      report.reused.push(spec.name);
      if (existing.is_archived || existing.archived_at !== null) {
        report.skipped.push({ name: spec.name, reason: 'community is archived' });
      } else if (existing.group_count > 0) {
        report.skipped.push({ name: spec.name, reason: `community already has ${existing.group_count} group(s)` });
      } else {
        fillable.push({ id: existing.id, name: spec.name });
      }
    }

    // 2. Deal the standalone published groups out over the empty communities, oldest first.
    //    FOR UPDATE: an admin assigning one of these groups at the same moment waits for (or is
    //    waited on by) this run, so a group that just got a community is never moved.
    if (fillable.length === 0) return;
    const standalone = await tx.query<{ id: string }>(
      `SELECT id FROM learning_groups
        WHERE community_id IS NULL AND archived_at IS NULL
        ORDER BY created_at ASC, id ASC
        FOR UPDATE`,
    );
    if (standalone.rows.length === 0) {
      for (const c of fillable) report.skipped.push({ name: c.name, reason: 'no standalone published learning group to attach' });
      return;
    }
    for (const [i, group] of standalone.rows.entries()) {
      const target = fillable[i % fillable.length]!;
      const before = await learningHubRepo.findGroupById(tx, group.id);
      const updated = await learningHubRepo.updateGroup(tx, group.id, { communityId: target.id });
      await writeAuditLog(tx, {
        actorId: null,
        actorType: 'SYSTEM',
        actionCode: DEMO_GROUP_ATTACH_AUDIT_ACTION,
        entityType: 'learning_group',
        entityId: group.id,
        before: { communityId: before?.community_id ?? null },
        after: { communityId: updated?.community_id ?? null },
        changedFields: ['communityId'],
      });
      (report.attached[target.name] ??= []).push(group.id);
    }
  });

  for (const name of report.created) log(`  created community "${name}"`);
  for (const name of report.reused) log(`  community "${name}" already exists`);
  for (const [name, ids] of Object.entries(report.attached)) log(`  "${name}": attached ${ids.length} group(s)`);
  for (const s of report.skipped) log(`  "${s.name}": not filled (${s.reason})`);
  const attachedCount = Object.values(report.attached).reduce((n, ids) => n + ids.length, 0);
  log(`demo-communities seed: ${report.created.length} community(ies) created, ${attachedCount} group(s) attached`);
  return report;
}
