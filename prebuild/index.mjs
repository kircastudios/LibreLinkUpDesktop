import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const webpack = require('webpack');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const prodOutDir = path.resolve(rootDir, 'release/app/dist/main');
const devDllDir = path.resolve(rootDir, '.erb/dll');
const workerEntry = path.resolve(rootDir, 'cloud-tracker/src/index.ts');
const workerTsconfig = path.resolve(rootDir, 'cloud-tracker/tsconfig.json');

fs.mkdirSync(prodOutDir, { recursive: true });
fs.mkdirSync(devDllDir, { recursive: true });

const compiler = webpack({
  mode: 'production',
  target: 'webworker',
  entry: workerEntry,
  experiments: {
    outputModule: true,
  },
  output: {
    path: prodOutDir,
    filename: 'cloud-worker.mjs',
    library: {
      type: 'module',
    },
    module: true,
    clean: false,
  },
  resolve: {
    extensions: ['.ts', '.js'],
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: {
          loader: require.resolve('ts-loader'),
          options: {
            transpileOnly: true,
            configFile: workerTsconfig,
            compilerOptions: {
              types: [],
              noEmit: false,
              target: 'ES2022',
              module: 'ESNext',
              moduleResolution: 'bundler',
            },
          },
        },
      },
    ],
  },
  optimization: {
    minimize: true,
  },
  stats: 'errors-warnings',
});

compiler.run((err, stats) => {
  if (err) {
    console.error('[prebuild] Webpack fatal error:', err);
    process.exit(1);
  }
  if (stats?.hasErrors()) {
    console.error(
      '[prebuild] Worker bundle errors:\n',
      stats.toString({ colors: false, errors: true }),
    );
    process.exit(1);
  }

  const outFile = path.join(prodOutDir, 'cloud-worker.mjs');
  if (!fs.existsSync(outFile) || fs.statSync(outFile).size < 100) {
    console.error('[prebuild] cloud-worker.mjs missing or empty at', outFile);
    process.exit(1);
  }

  fs.copyFileSync(outFile, path.join(devDllDir, 'cloud-worker.mjs'));
  console.log(
    `[prebuild] Bundled cloud-worker.mjs (${fs.statSync(outFile).size} bytes)`,
  );

  compiler.close((closeErr) => {
    if (closeErr) {
      console.error('[prebuild] Compiler close error:', closeErr);
      process.exit(1);
    }
  });
});
