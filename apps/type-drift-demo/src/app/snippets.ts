/** Code samples shown in the "Use it in your app" section. */
export const SNIPPETS = {
  appConfig: `import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideTypeDrift, typeDriftInterceptors } from '@ribaldry/ngx-type-drift/serve';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withInterceptors([...typeDriftInterceptors])),
    provideTypeDrift(),
  ],
};`,
  rc: `{
  "$schema": "./node_modules/@ribaldry/ngx-type-drift/typedriftrc.schema.json",
  "tsconfig": "./tsconfig.app.json",
  "mode": "errors",   // or "boolean" for pass/fail only
  "strict": false,    // true: undeclared properties are errors
  "http": [
    {
      "url": "/api/users/:id",
      "method": "GET",
      "response": { "type": "User", "from": "src/app/models/user.ts" }
    },
    {
      "url": "**/orders",
      "method": ["POST", "PUT"],
      "request":  { "type": "NewOrder", "from": "src/app/models/order.ts" },
      "response": { "type": "Order",    "from": "src/app/models/order.ts" }
    },
    {
      "url": { "regex": "/v\\\\d+/products$" },
      "response": { "type": "Product[]", "from": "src/app/models/product.ts" }
    }
  ]
}`,
  onDrift: `provideTypeDrift({
  onDrift: (report) =>
    inject(ToastService).error(\`\${report.url} does not match \${report.type}\`),
  onCheck: (report) => inject(DevPanel).log(report),
});`,
};
