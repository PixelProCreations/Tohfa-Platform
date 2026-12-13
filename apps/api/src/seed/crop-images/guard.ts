/**
 * The crop-image seed writes crop_master.image_key, uploads rows and files in blob storage, so it
 * is opt-in the same way the crop-detail seed is (crop-details/guard.ts): an explicit
 * SEED_CROP_IMAGES=true, never NODE_ENV=production, and an explicit DATABASE_URL whose target the
 * CLI prints before writing. Kept free of imports so the CLI can check it BEFORE config.ts or the
 * pool load.
 *
 * SEED_CROP_IMAGES_LOCAL_DIR (optional) points the LOCAL disk storage at another root instead of
 * apps/api/.local-uploads, so a scratch run never puts files in the developer's real upload
 * folder. It must be absolute, and it is refused when Azure storage is configured: the override
 * would then silently write files that no deployed API can serve.
 */
export function cropImagesSeedRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env['NODE_ENV'] === 'production') {
    return 'Refusing to run the crop-image seed when NODE_ENV=production.';
  }
  if (env['SEED_CROP_IMAGES'] !== 'true') {
    return 'The crop-image seed is opt-in: set SEED_CROP_IMAGES=true to run it (and check DATABASE_URL first).';
  }
  const url = env['DATABASE_URL'];
  if (url === undefined || url.length === 0) {
    return 'DATABASE_URL is required.';
  }
  const localDir = env['SEED_CROP_IMAGES_LOCAL_DIR'];
  if (localDir !== undefined && localDir.length > 0) {
    if (!localDir.startsWith('/')) {
      return 'SEED_CROP_IMAGES_LOCAL_DIR must be an absolute path.';
    }
    const azure = env['AZURE_STORAGE_CONNECTION_STRING'];
    if (azure !== undefined && azure.length > 0) {
      return 'SEED_CROP_IMAGES_LOCAL_DIR cannot be combined with Azure storage (AZURE_STORAGE_CONNECTION_STRING is set).';
    }
  }
  return null;
}
