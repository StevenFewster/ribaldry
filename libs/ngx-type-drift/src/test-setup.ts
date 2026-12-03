// The builder and schematic specs run in the node environment and need
// neither Angular nor zone.js. Loading zone.js there patches Node's
// MessagePort and throws uncaught errors on Node 20.
if (typeof window !== 'undefined') {
  await import('@angular/compiler');
  await import('@analogjs/vitest-angular/setup-zone');
  const { BrowserTestingModule, platformBrowserTesting } = await import('@angular/platform-browser/testing');
  const { getTestBed } = await import('@angular/core/testing');
  getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
}

export {};
