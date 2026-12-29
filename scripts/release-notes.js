// Prints the changelog section of a release tag. Fails when the tag, package.json and changelog disagree.
// Usage: node scripts/release-notes.js v1.2.3
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function fail(message) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message);
  process.exit(1);
}

const tag = process.argv[2];
const { version } = JSON.parse(read('package.json'));
if (tag !== `v${version}`) fail(`The tag is ${tag}, but package.json has version ${version}.`);

const lockVersion = JSON.parse(read('package-lock.json')).version;
if (lockVersion !== version) fail(`package-lock.json has version ${lockVersion}. Run "npm install".`);

const section = read('CHANGELOG.md')
  .replace(/\r\n/g, '\n')
  .split(/^## /m)
  .find((text) => text.split('\n', 1)[0].trim() === version);
const notes = section?.slice(section.indexOf('\n')).trim();
if (!notes) fail(`CHANGELOG.md has no notes under "## ${version}".`);
console.log(notes);
