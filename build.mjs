import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const alias = Object.fromEntries(['agent','degeneracy','shared'].map(name =>
    ['@goblinradar/' + name, './packages/' + name + '/src/index.ts']));
const {metafile} = await build({
    entryPoints: ['entry.ts'], alias, format: 'cjs', platform: 'node', target: 'node22',
    bundle: true, metafile: true, outfile: 'packages/cli/dist/goblinradar.cjs'
});
const deps = new Set();
for (const path of Object.keys(metafile.inputs)) {
    if (path.startsWith('node_modules/')) deps.add(path.split('/')[1]);
    else if (!/^(packages|schemas)\//.test(path) && path !== 'entry.ts') throw Error('Unexpected input: '+path);
}
const notices = [...deps].sort().map(name => {
    const dir = 'node_modules/' + name + '/';
    const version = JSON.parse(readFileSync(dir+'package.json')).version;
    const license = readFileSync(dir+(name==='require-from-string'?'license':'LICENSE'),'utf8');
    return name+' '+version+'\n\n'+license.trim();
});
writeFileSync('THIRD_PARTY.txt',notices.join('\n\n---\n\n')+'\n');
