# @ribaldry/ngx-type-drift

Catch drift between your API and your TypeScript types **while you develop**.

ngx-type-drift watches HTTP requests and responses (and, optionally, WebSocket messages) during `ng serve`. It compares each payload against the interface you already wrote and reports any mismatch in the browser console and in the `ng serve` terminal.

**[Live demo](https://stevenfewster.github.io/ribaldry/)**: one deliberately wrong interface, a custom modal reporter and WebSocket checks, against a real public API.

```
✗ type drift GET https://api.example.com/todos/1 (200)
  response body does not match Todo (src/app/models/todo.ts)  rule: get todo
    /completed  expected string, got boolean
    /dueDate    missing required property "dueDate"
```

- **Uses your existing interfaces.** It generates JSON Schema from your TypeScript types, so you don't write Zod schemas or decorators.
- **`ng serve` only.** `ng build` (any configuration) bundles an empty stub, so nothing reaches production.
- **Never breaks your app.** It observes payloads without changing them, and errors inside it are caught.
- **Pluggable reporting.** Pass your own `onDrift` to show a toast, a modal, or anything else.

## Install

```sh
ng add @ribaldry/ngx-type-drift
```

`ng add` makes these changes:

1. Switches your app's `serve` target to `@ribaldry/ngx-type-drift:dev-server`, a thin wrapper around `@angular/build:dev-server` that accepts all of its options.
2. Creates `.typedriftrc.json` in the project root.
3. Wires the interceptor and providers into `app.config.ts`:

```ts
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideTypeDrift, typeDriftInterceptors } from '@ribaldry/ngx-type-drift/serve';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withInterceptors([...typeDriftInterceptors])),
    provideTypeDrift(),
  ],
};
```

**Requirements:** Angular 20 or later, using the esbuild `application` builder (the default since Angular 17).

## Configure: `.typedriftrc.json`

```jsonc
{
  "$schema": "./node_modules/@ribaldry/ngx-type-drift/typedriftrc.schema.json",
  "tsconfig": "./tsconfig.app.json",
  "mode": "errors",          // "errors" lists every mismatch; "boolean" reports pass/fail only
  "strict": false,           // true: properties not declared on the type are errors
  "reportToTerminal": true,  // also print drift in the ng serve terminal
  "http": [
    {
      "url": "/api/users/:id",
      "method": "GET",
      "response": { "type": "User", "from": "src/app/models/user.ts" }
    },
    {
      "name": "create order",
      "url": "https://api.example.com/orders",
      "method": ["POST", "PUT"],
      "request":  { "type": "NewOrder", "from": "src/app/models/order.ts" },
      "response": { "type": "Order",    "from": "src/app/models/order.ts" }
    },
    {
      "url": { "regex": "/v\\d+/products$" },
      "response": { "type": "Product[]", "from": "src/app/models/product.ts" }
    }
  ],
  "ws": [
    {
      "url": "wss://chat.example.com/**",
      "direction": "in",
      "match": { "kind": "message" },
      "type": "ChatMessage",
      "from": "src/app/models/chat.ts"
    }
  ]
}
```

Comments and trailing commas are allowed. Paths are relative to the config file. The file is looked up in the project root first, then the workspace root. To use a different path, set the `typeDriftConfig` option on the serve target.

### URL patterns

| Pattern | Matches |
| --- | --- |
| `/api/users/:id` | one path segment for `:id`. Patterns starting with `/` also match absolute URLs by path. |
| `/api/*/items` | `*` = any characters within one segment |
| `https://api.example.com/**` | `**` = anything, across segments |
| `{ "regex": "...", "flags": "i" }` | a regular expression tested against the full URL |

Query strings are ignored unless the pattern contains a `?`.

### Types

`type` can name any exported `interface`, `type`, `enum` or `class`, including re-exports. Append `[]` (or wrap in `Array<…>`) for arrays. Generic instantiations such as `Page<User>` are not supported directly. Export an alias instead: `export type UserPage = Page<User>`.

Schemas are regenerated after every rebuild, so editing an interface takes effect on the next page reload. Edits to `.typedriftrc.json` are picked up automatically; refresh the browser to apply them. `Date` fields are expected to be strings, and string formats are not validated.

## Custom reporting

`onDrift` replaces the default `console.error` reporter. `onCheck` runs for every check, passing or failing. Both run in an injection context, so `inject()` works inside them:

```ts
provideTypeDrift({
  onDrift: (report) => inject(ToastService).error(`${report.url} does not match ${report.type}`),
  onCheck: (report) => inject(DevPanel).log(report),
  reportToTerminal: true, // overrides the config file
});
```

A `DriftReport` contains `kind` (`http`/`ws`), `direction` (`request`/`response`/`in`/`out`), `url`, `method`, `status`, `rule`, `type`, `from`, `ok`, `errors[]` (`{ path, keyword, message, expected, actual }`) and the `payload`.

In production these callbacks are passed to a function that ignores them, so they never run.

## WebSockets

When `ws` rules exist, ngx-type-drift wraps the global `WebSocket` during `ng serve`. It then checks outgoing `send()` payloads and incoming `message` events that are JSON. This covers raw sockets, rxjs `webSocket()` and libraries built on the native class. Use `match` to pick one variant of a discriminated union, and `direction` to limit checks to `in` or `out`.

## How "serve only" works

Your app imports `@ribaldry/ngx-type-drift/serve`, an entry point that exports an empty interceptor array and a no-op `provideTypeDrift()`. Only the `@ribaldry/ngx-type-drift:dev-server` builder redirects that import, through an esbuild plugin, to the real runtime (`@ribaldry/ngx-type-drift/serve-active`). The builder also adds middleware that serves the generated schemas and prints reports in the terminal. `ng build`, `ng test` and every other target see only the stub.

`TYPE_DRIFT_ACTIVE` (exported from `@ribaldry/ngx-type-drift/serve`) is `true` only under the dev-server.

> **Note:** the builder relies on `@angular/build`'s experimental `extensions` hook (esbuild plugins and middleware). Angular marks that API as unsupported, so this package pins its peer range to Angular versions it has been tested with.

## Troubleshooting

- **"Could not load config from the dev-server"**: the serve target is not using `@ribaldry/ngx-type-drift:dev-server`. Re-run `ng add @ribaldry/ngx-type-drift`, or set `"builder": "@ribaldry/ngx-type-drift:dev-server"` yourself.
- **"No schema for …"**: the terminal shows why generation failed. Usually the type isn't exported or the `from` path is wrong.
- **`HttpClientModule` apps**: interceptors are wired through `provideHttpClient(withInterceptors(...))`. Migrate to `provideHttpClient()`, or add `typeDriftInterceptors` to your interceptor setup by hand.
