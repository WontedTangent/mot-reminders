// Builds one small file for uploading to Cloudflare: dist/worker.min.js
// (Cloudflare's own tool, `npx wrangler deploy`, does not need this. It is for
// uploads through the Cloudflare API, where one compact file is easier to send.)
import { build, transformSync } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, rmSync, cpSync } from 'node:fs';
import { GARAGE_PAGE, OWNER_PAGE } from '../src/page.js';

// Shrink a page: minify its CSS and script, and drop the whitespace between tags.
function shrink(page) {
  const css = /<style>([\s\S]*?)<\/style>/.exec(page)[1];
  const js = /<script>([\s\S]*?)<\/script>/.exec(page)[1];
  const minCss = transformSync(css, { loader: 'css', minify: true }).code.trim();
  const minJs = transformSync(js, { loader: 'js', minify: true, target: 'es2019' }).code.trim();
  return page
    .replace(/<style>[\s\S]*?<\/style>/, () => `<style>${minCss}</style>`)
    .replace(/<script>[\s\S]*?<\/script>/, () => `<script>${minJs}</script>`)
    .replace(/>\s+</g, '><')
    .replace(/\n\s*/g, ' ');
}

rmSync('.build', { recursive: true, force: true });
cpSync('src', '.build', { recursive: true });
writeFileSync(
  '.build/page.js',
  `export const GARAGE_PAGE = ${JSON.stringify(shrink(GARAGE_PAGE))};\nexport const OWNER_PAGE = ${JSON.stringify(shrink(OWNER_PAGE))};\n`
);

mkdirSync('dist', { recursive: true });
await build({
  entryPoints: ['.build/worker.js'], bundle: true, format: 'esm', target: 'es2022',
  minify: true, charset: 'ascii', legalComments: 'none', outfile: 'dist/worker.min.js', logLevel: 'warning'
});
rmSync('.build', { recursive: true, force: true });

const out = readFileSync('dist/worker.min.js', 'utf8');
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');
const SIZE = Number(process.env.CHUNK || 4200);
const chunks = [];
for (let i = 0; i < out.length; i += SIZE) chunks.push(out.slice(i, i + SIZE));
writeFileSync('dist/chunks.json', JSON.stringify({ total: sha(out), length: out.length, chunks: chunks.map(c => ({ sha: sha(c), length: c.length, text: c })) }));
chunks.forEach((c, i) => writeFileSync(`dist/chunk-${i}.txt`, JSON.stringify(c)));
console.log(`dist/worker.min.js: ${out.length} characters, ${chunks.length} chunks, sha256 ${sha(out)}`);
console.log('non-ASCII characters:', [...out].filter(ch => ch.charCodeAt(0) > 126).length, '| backticks:', (out.match(/`/g) || []).length);
