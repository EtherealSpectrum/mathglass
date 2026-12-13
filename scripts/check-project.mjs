import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.bundle', 'www', 'dist', 'android', 'lib', '.git'].includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function checkJsSyntax(filePath) {
  try {
    execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
  } catch (err) {
    const detail = err.stderr ? err.stderr.toString().trim() : err.message;
    errors.push(`Syntax check failed in ${path.relative(ROOT, filePath)}:\n${detail}`);
  }
}

function checkRelativeImports(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const importRe = /(?:import|export)\s+(?:[^'"`;]+?\s+from\s+)?['"]([^'"]+)['"]/g;
  let match;
  while ((match = importRe.exec(src)) !== null) {
    const spec = match[1];
    if (!spec.startsWith('.')) continue;
    const resolved = path.resolve(path.dirname(filePath), spec);
    if (!fs.existsSync(resolved)) {
      errors.push(`Broken relative import in ${path.relative(ROOT, filePath)}: ${spec}`);
    }
  }
}

function validateJsonFile(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing JSON file: ${relPath}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in ${relPath}: ${err.message}`);
    return null;
  }
}

function validateHtmlLocalRefs(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing HTML entry: ${relPath}`);
    return;
  }
  const html = fs.readFileSync(full, 'utf8');
  const refRe = /<(?:script|link)\b[^>]+?\b(?:src|href)=["']([^"']+)["']/gi;
  let match;
  while ((match = refRe.exec(html)) !== null) {
    const raw = match[1].split('?')[0].split('#')[0];
    if (!raw || /^(?:https?:|data:|blob:|mailto:)/i.test(raw)) continue;
    const resolved = path.resolve(ROOT, raw);
    if (!fs.existsSync(resolved)) {
      errors.push(`Missing asset referenced in ${relPath}: ${raw}`);
    }
  }
}

const sourceDirs = ['js', 'desktop', 'mobile', 'scripts', 'tests'];
const jsFiles = [path.join(ROOT, 'server.js')];
for (const dir of sourceDirs) {
  walkFiles(path.join(ROOT, dir), file => /\.(js|mjs)$/.test(file), jsFiles);
}

for (const file of jsFiles) {
  checkJsSyntax(file);
}

for (const file of walkFiles(path.join(ROOT, 'js'), file => /\.(js|mjs)$/.test(file))) {
  checkRelativeImports(file);
}

validateJsonFile('package.json');
validateJsonFile('metadata.json');
const manifest = validateJsonFile('manifest.json');
if (manifest) {
  const manifestPaths = [];
  if (manifest.background?.service_worker) manifestPaths.push(manifest.background.service_worker);
  if (Array.isArray(manifest.background?.scripts)) manifestPaths.push(...manifest.background.scripts);
  if (manifest.side_panel?.default_path) manifestPaths.push(manifest.side_panel.default_path);
  if (manifest.sidebar_action?.default_panel) manifestPaths.push(manifest.sidebar_action.default_panel);
  for (const cs of manifest.content_scripts || []) {
    if (Array.isArray(cs.css)) manifestPaths.push(...cs.css);
    if (Array.isArray(cs.js)) manifestPaths.push(...cs.js);
  }
  for (const rel of manifestPaths) {
    if (!fs.existsSync(path.join(ROOT, rel))) {
      errors.push(`Missing file referenced in manifest.json: ${rel}`);
    }
  }
}

validateHtmlLocalRefs('popup.html');
validateHtmlLocalRefs('ai-ocr-guide.html');
validateHtmlLocalRefs('busytex-runner.html');
validateHtmlLocalRefs('offscreen.html');

if (errors.length > 0) {
  console.error(errors.join('\n\n'));
  process.exit(1);
}

console.log(`Project check passed (${jsFiles.length} JS/MJS files, manifests, and HTML asset references).`);
