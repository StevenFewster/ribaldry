// Merges @angular/build:dev-server's option schema with @ribaldry/ngx-type-drift's own
// options. The Angular CLI derives `ng serve` flags (--port, --open, …) from
// the builder schema, so every dev-server option must be declared.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const [, , ownSchemaPath, outPath] = process.argv;
const require = createRequire(import.meta.url);
const angular = JSON.parse(
  // `@angular/build` resolves to <pkg>/src/index.js and the schema is not in its exports map.
  readFileSync(join(dirname(require.resolve('@angular/build')), 'builders/dev-server/schema.json'), 'utf8'),
);
const own = JSON.parse(readFileSync(ownSchemaPath, 'utf8'));

const merged = {
  ...angular,
  $id: undefined,
  title: own.title,
  description: own.description,
  properties: { ...angular.properties, ...own.properties },
};
delete merged.$id;
writeFileSync(outPath, JSON.stringify(merged, null, 2) + '\n');
console.log(`merged ${Object.keys(merged.properties).length} options into ${outPath}`);
