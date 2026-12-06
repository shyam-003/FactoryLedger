const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  const projectDir = context.packager.projectDir;
  const srcNodeModules = path.join(projectDir, 'staging', 'backend', 'node_modules');
  const appName = `${context.packager.appInfo.productFilename}.app`;
  const dstNodeModules = path.join(
    context.appOutDir,
    appName,
    'Contents',
    'Resources',
    'backend',
    'node_modules'
  );

  if (!fs.existsSync(srcNodeModules)) {
    throw new Error(`Staged backend node_modules not found at ${srcNodeModules}`);
  }

  console.log(`  • copying backend node_modules into ${dstNodeModules}`);
  fs.rmSync(dstNodeModules, { recursive: true, force: true });
  fs.cpSync(srcNodeModules, dstNodeModules, { recursive: true });
};
