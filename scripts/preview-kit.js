// Preview the CV + cover letter design without running n8n.
// Runs the "Build ATS CV & letter files" Code node from the workflow export
// on a sample AI output and writes cv.html and letter.html.
//
//   node scripts/preview-kit.js [sample.json] [master_cv.txt] [outDir]
//
// Then print to PDF with any Chromium browser, e.g.:
//   google-chrome --headless --no-pdf-header-footer --print-to-pdf=cv.pdf out/cv.html
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const sampleFile = process.argv[2] || path.join(root, 'sample-data/sample_ai_output.json');
const masterFile = process.argv[3] || path.join(root, 'sample-data/sample_master_cv.txt');
const outDir = process.argv[4] || path.join(root, 'out');

const wf = JSON.parse(fs.readFileSync(path.join(root, 'workflows/01-daily-job-kit.json'), 'utf8'));
const code = wf.nodes.find(n => n.name === 'Build ATS CV & letter files').parameters.jsCode;
const sample = JSON.parse(fs.readFileSync(sampleFile, 'utf8'));
const master = fs.readFileSync(masterFile, 'utf8');

// Minimal stand-ins for the n8n globals the node uses
const $ = name => {
  if (name === 'Pick top matches') return { item: { json: sample.job } };
  if (name === 'Your profile & settings') return { first: () => ({ json: { master_cv: master, application_language: 'en', photo_url: '' } }) };
  throw new Error('Unknown node: ' + name);
};
const $json = { output: sample.ai };
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const $now = { setLocale: () => ({ toFormat: () => today }) };

const res = new Function('$', '$json', '$now', code)($, $json, $now).json;
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'cv.html'), res.cv_html);
fs.writeFileSync(path.join(outDir, 'letter.html'), res.cover_letter_html);
console.log('Wrote', path.join(outDir, 'cv.html'), 'and letter.html');
console.log('Keyword match:', res.keyword_match + '%', res.missing_keywords ? '| missing: ' + res.missing_keywords : '');
