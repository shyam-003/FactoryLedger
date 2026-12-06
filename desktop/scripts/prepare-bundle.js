const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const DESKTOP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(DESKTOP_DIR, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const STAGING_DIR = path.join(DESKTOP_DIR, 'staging');
const BUILD_DIR = path.join(DESKTOP_DIR, 'build');

function run(cmd, args, options = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', ...options });
}

function generateMacIcon() {
  const customLogo = path.join(BUILD_DIR, 'mac-app-logo.png');
  if (fs.existsSync(customLogo)) {
    console.log(`Using custom macOS app icon: ${customLogo}`);
    return;
  }

  const sourceIcon = path.join(FRONTEND_DIR, 'public', 'favicon.png');
  if (!fs.existsSync(sourceIcon)) {
    throw new Error(`Source icon not found at ${sourceIcon}`);
  }

  fs.mkdirSync(BUILD_DIR, { recursive: true });
  run('sips', ['-s', 'format', 'png', '-z', '1024', '1024', sourceIcon, '--out', customLogo]);
  console.log(`Generated app icon: ${customLogo}`);
}

function buildFrontend() {
  console.log('Building frontend with VITE_API_URL=/api...');
  run('npm', ['run', 'build'], {
    cwd: FRONTEND_DIR,
    env: { ...process.env, VITE_API_URL: '/api' },
  });
}

function stageBundle() {
  console.log('Staging backend and frontend assets...');
  fs.rmSync(STAGING_DIR, { recursive: true, force: true });

  const stagedFrontend = path.join(STAGING_DIR, 'frontend-dist');
  const stagedBackend = path.join(STAGING_DIR, 'backend');

  fs.mkdirSync(stagedBackend, { recursive: true });

  // 1. Copy built frontend
  fs.cpSync(path.join(FRONTEND_DIR, 'dist'), stagedFrontend, { recursive: true });

  // 2. Copy backend application files (excluding .env, logs, tests, seed scripts)
  fs.copyFileSync(path.join(BACKEND_DIR, 'package.json'), path.join(stagedBackend, 'package.json'));
  fs.copyFileSync(path.join(BACKEND_DIR, 'package-lock.json'), path.join(stagedBackend, 'package-lock.json'));
  fs.cpSync(path.join(BACKEND_DIR, 'src'), path.join(stagedBackend, 'src'), {
    recursive: true,
    filter: (src) => !src.endsWith('.test.js'),
  });
  fs.cpSync(path.join(BACKEND_DIR, 'prisma'), path.join(stagedBackend, 'prisma'), {
    recursive: true,
    filter: (src) => !src.endsWith('seed.js') && !src.endsWith('seed.ts'),
  });

  // 3. Copy backend node_modules and prune devDependencies (keeping generated .prisma/client)
  const sourceNodeModules = path.join(BACKEND_DIR, 'node_modules');
  const targetNodeModules = path.join(stagedBackend, 'node_modules');
  fs.cpSync(sourceNodeModules, targetNodeModules, { recursive: true });

  // Preserve generated Prisma Client across npm prune
  const prismaClientSrc = path.join(sourceNodeModules, '.prisma');
  run('npm', ['prune', '--omit=dev'], { cwd: stagedBackend });

  if (fs.existsSync(prismaClientSrc)) {
    const prismaClientDst = path.join(targetNodeModules, '.prisma');
    fs.rmSync(prismaClientDst, { recursive: true, force: true });
    fs.cpSync(prismaClientSrc, prismaClientDst, { recursive: true });
  }

  console.log(`Staged bundle ready at ${STAGING_DIR}`);
}

generateMacIcon();
buildFrontend();
stageBundle();
