import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';

const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 16);

function offlineAssets() {
    let scripture, dataPath;

    return {
        name: 'offline-assets',
        apply: 'build',
        async config() {
            scripture = JSON.stringify(JSON.parse(await readFile('data/esv.json', 'utf8')));
            dataPath = `data/esv-${digest(scripture)}.bin`;
            return { define: { __COMPRESSED_BIBLE__: JSON.stringify('/' + dataPath) } };
        },
        async buildStart() {
            const emit = (fileName, source) => this.emitFile({ type: 'asset', fileName, source });
            // Use .bin to prevent static servers from applying Content-Encoding: gzip.
            emit(dataPath, gzipSync(scripture, { level: 9 }));
            emit('data/esv.json', scripture);
            for (const font of ['dm-sans', 'source-serif-4']) {
                emit('licenses/' + font + '.txt', await readFile('node_modules/@fontsource-variable/' + font + '/LICENSE'));
            }
            for (const name of ['LICENSE-APACHE', 'LICENSE-MIT', 'THIRD_PARTY_LICENSES.md']) {
                emit('licenses/phonon-' + name + '.txt', await readFile('node_modules/phonon-tts/' + name));
            }
            const files = ['manifest.json', ...(await readdir('icons')).map(name => 'icons/' + name)];
            for (const file of files) emit(file, await readFile(file));
        },
        generateBundle: {
            order: 'post',
            async handler(_, bundle) {
                // Version the worker along with the shell, including Vite's hashed fonts and images.
                const paths = Object.keys(bundle).filter(name => !name.startsWith('data/')).sort();
                const version = digest(paths.map(path => {
                    const item = bundle[path];
                    return path + digest(item.type === 'chunk' ? item.code : item.source);
                }).join('\n'));
                const manifest = { version, paths: paths.map(path => '/' + path), dataPath: '/' + dataPath };
                this.emitFile({
                    type: 'asset',
                    fileName: 'sw.js',
                    source: `const build = ${JSON.stringify(manifest)};\n${await readFile('sw.js', 'utf8')}`
                });
            }
        }
    };
}

export default defineConfig({
    plugins: [offlineAssets()],
    optimizeDeps: { exclude: ['phonon-tts'] },
    worker: { format: 'es' },
    server: { open: false },
    preview: { open: false }
});
