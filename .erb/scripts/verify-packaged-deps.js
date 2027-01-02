const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

function findResourceTargets(directory) {
  if (!fs.existsSync(directory)) return [];
  const targets = [];
  fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
    if (!entry.isDirectory()) return;
    const entryPath = path.join(directory, entry.name);
    if (entry.name.endsWith('-unpacked')) {
      targets.push({
        label: entryPath,
        resourcesDir: path.join(entryPath, 'resources'),
      });
    } else if (entry.name === 'mac' || entry.name.startsWith('mac-')) {
      fs.readdirSync(entryPath, { withFileTypes: true }).forEach((child) => {
        if (child.isDirectory() && child.name.endsWith('.app')) {
          const appPath = path.join(entryPath, child.name);
          targets.push({
            label: appPath,
            resourcesDir: path.join(appPath, 'Contents/Resources'),
          });
        }
      });
    }
  });
  return targets;
}

function findNativeFiles(directory) {
  const files = [];
  fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...findNativeFiles(entryPath));
    } else if (entry.name.endsWith('.node')) {
      files.push(entryPath);
    }
  });
  return files;
}

const buildDir = path.resolve('release/build');
const resourceTargets = findResourceTargets(buildDir);

if (resourceTargets.length === 0) {
  throw new Error(`没有找到可校验的解包产物：${buildDir}`);
}

const requiredFiles = [
  'node_modules/better-sqlite3/package.json',
  'node_modules/better-sqlite3/lib/index.js',
  'node_modules/node-window-manager/package.json',
];

resourceTargets.forEach(({ label, resourcesDir }) => {
  if (/^(win|linux)(?:-[\w]+)?-unpacked$/.test(path.basename(label))) {
    const native = path.join(resourcesDir, 'assets', 'native');
    const model = path.join(native, 'UAF-V3-D256-ppo.onnx');
    const digest = createHash('sha256').update(fs.readFileSync(model)).digest('hex');
    if (digest !== '206a7d209b1dee57b4038048ef4bdf42bee9de7a7b61490f43b116fb6e25ec43') {
      throw new Error(`UAF 内置模型校验失败：${model}`);
    }
    for (const teacher of ['UmaShowMonteCarloUAF.onnx', 'UAF-V1-residual-frozen128.onnx']) {
      if (fs.existsSync(path.join(native, teacher))) {
        throw new Error(`安装包中不应包含训练教师模型：${teacher}`);
      }
    }
    const worker = path.basename(label).startsWith('win')
      ? 'UmaShowMonteCarloUAF.exe'
      : 'UmaShowMonteCarloUAF';
    fs.accessSync(path.join(native, worker), fs.constants.R_OK);
  }
  const asarUnpackedDir = path.join(resourcesDir, 'app.asar.unpacked');
  const missingFiles = requiredFiles.filter(
    (relativePath) => !fs.existsSync(path.join(asarUnpackedDir, relativePath)),
  );
  const nativeFiles = fs.existsSync(asarUnpackedDir)
    ? findNativeFiles(asarUnpackedDir)
    : [];

  if (missingFiles.length > 0 || nativeFiles.length === 0) {
    throw new Error(
      [
        `打包产物缺少运行依赖：${label}`,
        ...missingFiles.map((file) => `- ${file}`),
        ...(nativeFiles.length === 0 ? ['- 没有找到任何 .node 原生模块'] : []),
      ].join('\n'),
    );
  }
});

console.log('Packaged native dependencies verified.');
