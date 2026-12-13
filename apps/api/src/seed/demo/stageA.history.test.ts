/**
 * Stage A crop history, no database: the displaced-crop restore of ensureCropLifecycle must never
 * hide the error that made the seed stop (the restore itself can fail on BR-46 then).
 */
import { describe, expect, it } from 'vitest';
import { runThenRestore } from './stageA.history.js';

describe('demo seed stage A: restoring a displaced GROWING crop', () => {
  it('a restore that fails after the work failed is logged, and the original error is the one thrown', async () => {
    const logged: string[] = [];
    const original = new Error('diary write failed');
    const restoreError = Object.assign(new Error('Plot already has another crop in status GROWING.'), {
      code: 'CROP_PLOT_ALREADY_GROWING',
    });

    await expect(
      runThenRestore(
        async () => {
          throw original;
        },
        async () => {
          throw restoreError;
        },
        (message) => logged.push(message),
      ),
    ).rejects.toBe(original);
    expect(logged.length).toBe(1);
    expect(logged[0]).toContain('Plot already has another crop in status GROWING.');
  });

  it('a restore that fails after the work succeeded is thrown (nothing to mask)', async () => {
    const restoreError = new Error('restore failed');
    await expect(
      runThenRestore(async () => 'done', async () => {
        throw restoreError;
      }, () => undefined),
    ).rejects.toBe(restoreError);
  });

  it('the restore always runs, and the work result comes back when both succeed', async () => {
    const calls: string[] = [];
    const work = runThenRestore(
      async () => {
        calls.push('work');
        return 42;
      },
      async () => {
        calls.push('restore');
      },
      () => undefined,
    );
    await expect(work).resolves.toBe(42);
    expect(calls).toEqual(['work', 'restore']);

    const failing = runThenRestore(
      async () => {
        calls.push('work2');
        throw new Error('boom');
      },
      async () => {
        calls.push('restore2');
      },
      () => undefined,
    );
    await expect(failing).rejects.toThrow('boom');
    expect(calls).toEqual(['work', 'restore', 'work2', 'restore2']);
  });
});
