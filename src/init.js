import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_FILES } from './config.js';
import { color, rel } from './util.js';

const SKILL = new URL('../skill/refresh-projects/SKILL.md', import.meta.url);
const TEMPLATE = new URL('../templates/shipshot.config.js', import.meta.url);

/** Start a config, and install the refresh-projects skill where Claude Code finds it. */
export async function init({ cwd = process.cwd(), force = false } = {}) {
  const existing = CONFIG_FILES.map((f) => join(cwd, f)).find((f) => existsSync(f));
  if (existing) {
    console.log(`${color.dim('kept     ')} ${rel(existing)}`);
  } else {
    await copyFile(TEMPLATE, join(cwd, 'shipshot.config.js'));
    console.log(`${color.green('created  ')} shipshot.config.js`);
  }

  const dir = join(cwd, '.claude', 'skills', 'refresh-projects');
  const file = join(dir, 'SKILL.md');
  const skill = await readFile(SKILL, 'utf8');
  if (existsSync(file) && !force) {
    const same = (await readFile(file, 'utf8')) === skill;
    console.log(same ? `${color.dim('kept     ')} ${rel(file)}` : `${color.yellow('kept     ')} ${rel(file)} ${color.dim("(yours differs from this version's; --force replaces it)")}`);
  } else {
    const replaced = existsSync(file);
    await mkdir(dir, { recursive: true });
    await writeFile(file, skill);
    console.log(`${color.green(replaced ? 'updated  ' : 'installed')} ${rel(file)}`);
  }

  console.log(`
Next:
  1. Describe your projects in shipshot.config.js.
  2. ${color.bold('npx shipshot shots')}          take the screenshots and frame them
  3. ${color.bold('/refresh-projects')}           in Claude Code: bring write-ups and shots up to date, as a pull request`);
  return 0;
}
