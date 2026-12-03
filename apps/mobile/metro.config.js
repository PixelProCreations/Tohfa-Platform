/* eslint-disable @typescript-eslint/no-require-imports */
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const fs = require('fs');
const path = require('path');

// Path to repository root and required monorepo folders
const monorepoRoot = path.resolve(__dirname, '../..');
const packagesDir = path.resolve(monorepoRoot, 'packages');
const monorepoNodeModules = path.resolve(monorepoRoot, 'node_modules');

/**
 * Metro configuration for PNPM monorepo.
 *
 * Single entry point (index.js) for every role — farmer, customer and admin
 * screens all ship in one bundle, and which ones a signed-in user sees is
 * decided at runtime by their account's role, not by which entry file was
 * built. BR-16 farm-anonymity is enforced server-side (the catalog
 * serializer's allow-list), not by bundler config; the import-graph
 * discipline between role directories is still worth keeping, see
 * src/tests/cross_role_import_guard.test.ts.
 *
 * https://reactnative.dev/docs/metro
 */
const defaultConfig = getDefaultConfig(__dirname);
const { assetExts, sourceExts } = defaultConfig.resolver;

// metro-config 0.87 (pulled in by @react-native/metro-config 0.88) has a
// package.json "exports" map that blocks the old deep import
// 'metro-config/src/defaults/exclusionList'. The supported path is the
// 'private/*' subpath, resolved from @react-native/metro-config's own copy
// because pnpm does not hoist metro-config into this app's node_modules.
const exclusionListPath = require.resolve('metro-config/private/defaults/exclusionList', {
  paths: [require.resolve('@react-native/metro-config')],
});
const exclusionList = require(exclusionListPath).default;

/**
 * Native libraries the customer screens import but that are not installed in
 * this checkout (adding them needs a native rebuild of the APK -- an owner
 * decision). While a package is absent from node_modules, Metro resolves it to
 * a fail-closed stand-in under src/shell/native/unavailable/ (see index.ts
 * there). Once the package is installed, the real library wins automatically.
 */
const UNAVAILABLE_NATIVE_STUBS = {
  'react-native-razorpay': 'razorpay.ts',
  '@react-native-firebase/app': 'firebaseApp.ts',
  '@react-native-firebase/messaging': 'firebaseMessaging.ts',
  'react-native-image-picker': 'imagePicker.ts',
  '@react-native-community/geolocation': 'geolocation.ts',
  'react-native-qrcode-svg': 'qrcodeSvg.tsx',
};

function isInstalled(packageName) {
  try {
    require.resolve(`${packageName}/package.json`, { paths: [__dirname] });
    return true;
  } catch {
    return false;
  }
}

const stubbedNativeModules = Object.fromEntries(
  Object.entries(UNAVAILABLE_NATIVE_STUBS)
    .filter(([name]) => !isInstalled(name))
    .map(([name, file]) => [name, path.resolve(__dirname, 'src/shell/native/unavailable', file)]),
);

const resolvedExtraModules = {
  ...stubbedNativeModules,
};
try {
  resolvedExtraModules.invariant = path.dirname(
    require.resolve('invariant/package.json', {
      paths: [__dirname, path.join(monorepoNodeModules, '.pnpm', 'node_modules')],
    }),
  );
} catch {
  // Handled by normal node_modules lookup if hoisted directly
}

const NON_BUNDLE_TOOL_PACKAGES = new Set([
  '@react-native/community-cli-plugin',
  '@react-native/codegen',
  '@react-native/dev-middleware',
  '@react-native/debugger-frontend',
  '@react-native/gradle-plugin',
  '@react-native/metro-config',
  '@react-native/babel-preset',
  '@babel/core',
  'metro',
  'metro-config',
  'metro-babel-transformer',
  'typescript',
  'vitest',
  'eslint',
  'playwright',
  'material-symbols',
  'firebase',
]);

/**
 * On Windows, Metro falls back to FallbackWatcher which opens one fs.watch handle
 * per directory. Crawling/watching all 20k+ directories inside monorepo
 * node_modules/.pnpm stalls past MAX_WAIT_TIME ("Error: Failed to start watch mode.").
 * Block non-mobile and CLI/tooling .pnpm buckets so FallbackWatcher only watches
 * packages actually reachable in the mobile JS bundle.
 */
function getWindowsPnpmBlockPatterns() {
  if (process.platform !== 'win32') {
    return [];
  }
  const pnpmDir = path.join(monorepoNodeModules, '.pnpm');
  if (!fs.existsSync(pnpmDir)) {
    return [];
  }

  const seenPkgDirs = new Set();
  const queue = [];

  const enqueuePackageDir = (dir) => {
    try {
      const real = fs.realpathSync(dir);
      if (!seenPkgDirs.has(real)) {
        seenPkgDirs.add(real);
        queue.push(real);
      }
    } catch {
      // Ignore broken or unresolvable optional symlinks
    }
  };

  const resolveFromAncestors = (fromDir, pkgName) => {
    let cur = fromDir;
    while (cur.length >= monorepoRoot.length) {
      const candidate = path.join(cur, 'node_modules', pkgName);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
      const next = path.dirname(cur);
      if (next === cur) {
        break;
      }
      cur = next;
    }
    return null;
  };

  const followPackage = (pkgDir, extraDeps) => {
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      return;
    }
    let pkg;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    } catch {
      return;
    }
    const deps = {
      ...(pkg.dependencies || {}),
      ...(extraDeps || {}),
    };
    for (const dep of Object.keys(deps)) {
      if (NON_BUNDLE_TOOL_PACKAGES.has(dep)) {
        continue;
      }
      const resolved = resolveFromAncestors(pkgDir, dep);
      if (resolved) {
        enqueuePackageDir(resolved);
      }
    }
  };

  const rootSeedDeps = {
    '@babel/runtime': '*',
    'metro-runtime': '*',
    '@react-native/js-polyfills': '*',
    invariant: '*',
  };
  for (const polyfillPath of [
    ...(defaultConfig.serializer?.getPolyfills?.({ platform: 'android' }) || []),
    ...(defaultConfig.serializer?.getPolyfills?.({ platform: 'ios' }) || []),
    defaultConfig.resolver?.emptyModulePath,
  ]) {
    if (polyfillPath) {
      enqueuePackageDir(path.dirname(polyfillPath));
    }
  }
  const workspaceRoots = [
    __dirname,
    path.join(packagesDir, 'design-tokens'),
    path.join(packagesDir, 'mobile-ui'),
    path.join(packagesDir, 'shared-types'),
  ];
  for (const rootDir of workspaceRoots) {
    followPackage(rootDir, rootSeedDeps);
  }
  while (queue.length > 0) {
    followPackage(queue.shift(), null);
  }

  const reachableBuckets = new Set();
  const pnpmMarker = `${path.sep}.pnpm${path.sep}`;
  for (const pkgPath of seenPkgDirs) {
    const markerIdx = pkgPath.indexOf(pnpmMarker);
    if (markerIdx !== -1) {
      const bucket = pkgPath.slice(markerIdx + pnpmMarker.length).split(path.sep)[0];
      if (bucket) {
        reachableBuckets.add(bucket);
      }
    }
  }

  const blockedBuckets = fs
    .readdirSync(pnpmDir)
    .filter((entry) => entry !== 'node_modules' && !reachableBuckets.has(entry));

  const patterns = [
    new RegExp('[/\\\\]node_modules[/\\\\]\\.(?:bin|cache|vite)(?:[/\\\\]|$)'),
    new RegExp('[/\\\\]node_modules[/\\\\]\\.pnpm[/\\\\]node_modules(?:[/\\\\]|$)'),
    new RegExp('[/\\\\]react-native[/\\\\]React(?:[/\\\\]|$)'),
    new RegExp(
      '[/\\\\]node_modules[/\\\\].*[/\\\\](?:ReactAndroid|ReactCommon|ReactApple|sdks|third-party|android|ios|macos|windows|cpp|cmake|\\.cxx|__tests__|__mocks__|docs|example|@types|typings|flow)(?:[/\\\\]|$)',
    ),
    new RegExp(
      '[/\\\\](?:android[/\\\\]\\.gradle|android[/\\\\]build|android[/\\\\]app[/\\\\]build|ios[/\\\\]build|\\.git|\\.gradle|\\.agents|apps[/\\\\]api|apps[/\\\\]web|apps[/\\\\]admin-web|db|docs|infra|scripts)(?:[/\\\\]|$)',
    ),
  ];
  const escapeRegex = (str) => str.replace(/[.*+?^$|()[\]{}\\]/g, '\\$&');
  const CHUNK_SIZE = 200;
  for (let i = 0; i < blockedBuckets.length; i += CHUNK_SIZE) {
    const chunk = blockedBuckets.slice(i, i + CHUNK_SIZE).map(escapeRegex).join('|');
    patterns.push(new RegExp(`[/\\\\]node_modules[/\\\\]\\.pnpm[/\\\\](?:${chunk})(?:[/\\\\]|$)`));
  }
  const rootEsc = escapeRegex(monorepoNodeModules.replaceAll(path.sep, '/'));
  const nonPnpmTopEntries = fs
    .readdirSync(monorepoNodeModules)
    .filter((entry) => entry !== '.pnpm');
  for (let i = 0; i < nonPnpmTopEntries.length; i += CHUNK_SIZE) {
    const chunk = nonPnpmTopEntries.slice(i, i + CHUNK_SIZE).map(escapeRegex).join('|');
    patterns.push(new RegExp(`^${rootEsc}/(?:${chunk})(?:[/\\\\]|$)`));
  }
  return patterns;
}

const baseBlockList = exclusionList([
  /.*[/\\]android[/\\]\.gradle[/\\].*/,
  /.*[/\\]android[/\\]build[/\\].*/,
  /.*[/\\]android[/\\]app[/\\]build[/\\].*/,
  /.*[/\\]ios[/\\]build[/\\].*/,
  /.*[/\\]\.git[/\\].*/,
  /.*[/\\]\.gradle[/\\].*/,
  /.*[/\\]\.agents[/\\].*/,
  /.*[/\\]apps[/\\]api[/\\].*/,
  /.*[/\\]apps[/\\]web[/\\].*/,
  /.*[/\\]apps[/\\]admin-web[/\\].*/,
  /.*[/\\]db[/\\].*/,
  /.*[/\\]docs[/\\].*/,
  /.*[/\\]infra[/\\].*/,
  /.*[/\\]scripts[/\\].*/,
]);

const windowsPnpmBlockPatterns = getWindowsPnpmBlockPatterns();
// Append cross-separator patterns directly outside exclusionList(), since
// exclusionList replaces '/' with '\' on Windows while FallbackWatcher converts
// paths to '/' before testing ignore patterns.
const combinedBlockList =
  windowsPnpmBlockPatterns.length === 0
    ? baseBlockList
    : new RegExp(
        [baseBlockList.source, ...windowsPnpmBlockPatterns.map((pattern) => pattern.source)].join('|'),
      );

const config = {
  watchFolders: [packagesDir, monorepoNodeModules],
  // .svg files are compiled to React components by react-native-svg-transformer
  // rather than bundled as static assets, so svg moves from assetExts to
  // sourceExts. Farmer's registration/profile screens import icons this way.
  transformer: {
    babelTransformerPath: require.resolve('react-native-svg-transformer'),
  },
  resolver: {
    blockList: combinedBlockList,
    assetExts: assetExts.filter((ext) => ext !== 'svg'),
    sourceExts: [...sourceExts, 'svg'],
    nodeModulesPaths: [
      path.resolve(__dirname, 'node_modules'),
      path.resolve(monorepoRoot, 'node_modules'),
    ],
    extraNodeModules: resolvedExtraModules,
    // Follow pnpm symlinks into the .pnpm virtual store
    unstable_enableSymlinks: true,
    // Watchman crashes here whenever macOS revokes its Full Disk Access grant
    // (happens on every reinstall since it lives under ~/Downloads, a
    // TCC-protected folder) -- fall back to Metro's built-in Node crawler
    // instead of depending on that grant staying in place.
    useWatchman: false,
  },
};

module.exports = mergeConfig(defaultConfig, config);
