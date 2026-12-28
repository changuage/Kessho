import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
const load = (name) => read(dir + name, 'utf8');
const logo = load('logo.svg');
const grain = read(dir + '../synth-sequencer/paper-grain.png').toString('base64');
const { outputFiles } = await build({
  absWorkingDir: dir,
  entryPoints: ['app.js'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2020',
});
write(
  dir + 'index.html',
  load('shell.html')
    .replace('<!--logo-->', () => logo)
    .replace('/*css*/', () => load('paper.css').replace('grain.png', 'data:image/png;base64,' + grain))
    .replace('/*js*/', () => outputFiles[0].text.replaceAll('</script', '<\\/script')),
);
