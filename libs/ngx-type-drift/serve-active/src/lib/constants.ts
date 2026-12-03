import type { TypeRef } from '@ribaldry/ngx-type-drift';

// Mirrors src/lib/types.ts. Duplicated because a secondary entry point
// cannot import runtime values across entry points without a bare-specifier
// import that the dev-server would have to resolve.
export const TYPE_DRIFT_CONFIG_ENDPOINT = '/__type-drift/config';
export const TYPE_DRIFT_REPORT_ENDPOINT = '/__type-drift/report';

export function schemaKey(ref: TypeRef): string {
  return `${ref.from}#${ref.type}`;
}
