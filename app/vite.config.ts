import { defineConfig, type ResolvedConfig, type Plugin, type ViteDevServer } from 'vite'
import fs from 'node:fs';
import path from 'node:path';
import vue from '@vitejs/plugin-vue'
import type { IncomingMessage, ServerResponse } from 'node:http';

const milsymbolBrowserBundle = path.resolve(import.meta.dirname, 'node_modules/milsymbol/dist/milsymbol.js');

// Video.js 10 custom elements used in templates - keep in sync with VideoPlayer.vue
const videoJsElements = new Set(['live-video-player', 'live-video-skin']);

/**
 * Vite compiles `?worker&url` bundles (Atlas + MapLibre workers) and their
 * chunks in a separate build it never records in `manifest.json`, so the
 * service worker's manifest-driven precache misses them and `new Worker(...)`
 * 404s after a deploy. This injects those leftover chunks back into the
 * manifest as synthetic `worker:` entries, so the SW's normal walk precaches them.
 */
function precacheWorkerAssetsPlugin(): Plugin {
    let outDir = 'dist';

    return {
        name: 'cloudtak-precache-worker-assets',
        apply: 'build',
        configResolved(config: ResolvedConfig) {
            outDir = path.resolve(config.root, config.build.outDir);
        },
        closeBundle() {
            const manifestPath = path.join(outDir, '.vite', 'manifest.json');
            const assetsDir = path.join(outDir, 'assets');

            if (!fs.existsSync(manifestPath) || !fs.existsSync(assetsDir)) return;

            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, {
                file?: string;
                name?: string;
                src?: string;
                css?: string[];
                assets?: string[];
            }>;

            const referenced = new Set<string>();
            for (const entry of Object.values(manifest)) {
                if (entry.file) referenced.add(entry.file);
                for (const file of entry.css ?? []) referenced.add(file);
                for (const file of entry.assets ?? []) referenced.add(file);
            }

            const workerAssets = fs.readdirSync(assetsDir)
                .map((name) => `assets/${name}`)
                .filter((rel) => (rel.endsWith('.js') || rel.endsWith('.css')) && !referenced.has(rel))
                .sort();

            for (const file of workerAssets) {
                // Namespaced key so these never collide with real Vite entries.
                manifest[`worker:${file}`] = { file, src: `worker:${file}` };
            }

            fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

            console.log(`[vite] Injected ${workerAssets.length} worker asset(s) into the manifest for service-worker precache`);
        },
    };
}

export default defineConfig(({ mode }) => {
    return {
        tsconfig: path.resolve(import.meta.dirname, './tsconfig.json'),
        define: {
            'import.meta.env.HASH': JSON.stringify(Math.random().toString(36).substring(2, 15)),
        },
        plugins: [
            vue({
                template: {
                    compilerOptions: {
                        isCustomElement: (tag) => videoJsElements.has(tag),
                    },
                },
            }),
            precacheWorkerAssetsPlugin(),
            {
                name: 'configure-server',
                configureServer(server: ViteDevServer) {
                    server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: (err?: any) => void) => {
                        if (req.url?.startsWith('/admin') && !path.extname(req.url)) {
                            req.url = '/admin.html';
                        } else if (req.url?.startsWith('/connection') && !path.extname(req.url)) {
                            req.url = '/connection.html';
                        } else if (req.url?.startsWith('/setup') && !path.extname(req.url)) {
                            req.url = '/setup.html';
                        } else if (req.url?.startsWith('/video') && !path.extname(req.url)) {
                            req.url = '/video.html';
                        } else if (req.url?.startsWith('/board') && !path.extname(req.url)) {
                            req.url = '/board.html';
                        } else if (req.url?.startsWith('/forms') && !path.extname(req.url)) {
                            req.url = '/forms.html';
                        } else if (req.url?.startsWith('/docs') && !path.extname(req.url)) {
                            req.url = '/docs.html';
                        }
                        next();
                    });
                }
            }
        ],
        optimizeDeps: {
            include: ["showdown", "@tak-ps/vue-tabler"],
        },
        resolve: {
            alias: {
                'milsymbol': milsymbolBrowserBundle,
                '@tak-ps/cloudtak': path.resolve(import.meta.dirname, './plugin.ts'),
                '@': path.resolve(import.meta.dirname, './src'),
                '@cloudtak/api-types': path.resolve(import.meta.dirname, '../api/derived-types.d.ts'),
                '@cloudtak/tiles-types': path.resolve(import.meta.dirname, '../tasks/pmtiles/derived-types.d.ts'),
            }
        },
        build: {
            manifest: true,
            target: 'esnext',
            rolldownOptions: {
                input: {
                    main: path.resolve(import.meta.dirname, 'index.html'),
                    docs: path.resolve(import.meta.dirname, 'docs.html'),
                    video: path.resolve(import.meta.dirname, 'video.html'),
                    board: path.resolve(import.meta.dirname, 'board.html'),
                    forms: path.resolve(import.meta.dirname, 'forms.html'),
                    admin: path.resolve(import.meta.dirname, 'admin.html'),
                    connection: path.resolve(import.meta.dirname, 'connection.html'),
                    setup: path.resolve(import.meta.dirname, 'setup.html'),
                },
            },
        },
        worker: {
            format: 'es'
        },
        server: {
            port: 8080,
            watch: {
                ignored: ['**/src-tauri/**'],
            },
            proxy: {
                '/api': {
                    ws: true,
                    target: 'http://localhost:5001',
                    changeOrigin: true,
                }
            }
        },
        test: {
            environment: 'jsdom',
            globals: true,
            deps: {
                inline: ['@tak-ps/vue-tabler']
            },
            setupFiles: ['./src/test/setup.ts'],
            coverage: {
                provider: 'v8',
                reporter: ['text', 'lcov'],
                include: ['src/**/*.{ts,js,vue}'],
                exclude: [
                    'src/test/**',
                    '**/*.spec.ts',
                    '**/*.d.ts',
                ],
            },
        },
    };
})

