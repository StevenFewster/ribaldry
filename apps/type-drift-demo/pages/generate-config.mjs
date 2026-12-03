// Writes the runtime config the dev-server would serve at /__type-drift/config
// to a static file, for the GitHub Pages build. Uses the library's own builder
// code from dist, so run `nx build ngx-type-drift` first.
//
// usage: node generate-config.mjs <.typedriftrc.json> <out.json>
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [configPath, outFile] = process.argv.slice(2);
if (!configPath || !outFile) {
  console.error('usage: node generate-config.mjs <.typedriftrc.json> <out.json>');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const { TypeDriftState } = require(resolve('dist/libs/ngx-type-drift/builders/dev-server/state.js'));

const state = new TypeDriftState(resolve(configPath), {
  info: (m) => console.log(m),
  warn: (m) => console.warn(m),
  error: (m) => console.error(m),
});
const runtime = state.getRuntimeConfig();
if (!runtime.enabled || Object.keys(runtime.schemaErrors).length) {
  console.error('Schema generation failed:', runtime.schemaErrors);
  process.exit(1);
}
writeFileSync(resolve(outFile), JSON.stringify({ ...runtime, reportToTerminal: false }));
console.log(`wrote ${outFile}`);
