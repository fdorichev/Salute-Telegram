import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  legalComments: 'none',
  outfile: 'app.js',
  logLevel: 'info',
};

if (watch) {
  const { context } = await import('esbuild');
  const ctx = await context(options);
  await ctx.watch();
  console.log('watching src/ ...');
} else {
  await build(options);
  console.log('built app.js');
  stampAssets();
}

// Cache-busting: ?v=<content hash> on app.js and style.css in index.html.
function stampAssets() {
  const hash = (file) => createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 8);
  let html = readFileSync('index.html', 'utf8');
  for (const file of ['app.js', 'style.css']) {
    html = html.replace(new RegExp(`\\./${file.replace('.', '\\.')}(\\?v=\\w+)?"`), `./${file}?v=${hash(file)}"`);
  }
  writeFileSync('index.html', html);
}
