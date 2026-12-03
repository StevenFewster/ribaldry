import * as path from 'node:path';
import type * as TS from 'typescript';
import type { TypeRef } from '../../src/lib/types';

type SchemaGenModule = typeof import('ts-json-schema-generator');

export interface GenerationResult {
  schemas: Record<string, object>;
  errors: Record<string, string>;
  durationMs: number;
}

/**
 * Turns `{ type, from }` references into JSON Schemas. Keeps the previous
 * `ts.Program` so later runs only re-parse files that changed.
 */
export class SchemaGenerator {
  private program?: TS.Program;
  private readonly ts: typeof TS;
  private readonly tjs: SchemaGenModule;

  constructor(
    /** Directory that `from` paths are relative to (the config file's directory). */
    private readonly baseDir: string,
    /** Absolute path to a tsconfig, or undefined for sensible defaults. */
    private readonly tsconfigPath: string | undefined,
  ) {
    // Use the TypeScript instance that ts-json-schema-generator itself uses,
    // so `instanceof`-style checks inside it see the same AST nodes.
    const tjsPath = require.resolve('ts-json-schema-generator');
    this.tjs = require(tjsPath) as SchemaGenModule;
    this.ts = require(require.resolve('typescript', { paths: [tjsPath] })) as typeof TS;
  }

  generate(refs: TypeRef[]): GenerationResult {
    const started = Date.now();
    const ts = this.ts;
    const schemas: Record<string, object> = {};
    const errors: Record<string, string> = {};

    const unique = new Map<string, TypeRef>();
    for (const r of refs) unique.set(`${r.from}#${r.type}`, r);
    if (!unique.size) return { schemas, errors, durationMs: 0 };

    const rootNames = [...new Set([...unique.values()].map((r) => path.resolve(this.baseDir, r.from)))];
    const options = this.compilerOptions();
    this.program = ts.createProgram({ rootNames, options, oldProgram: this.program });
    const checker = this.program.getTypeChecker();

    const config = {
      ...this.tjs.DEFAULT_CONFIG,
      skipTypeCheck: true,
      additionalProperties: false,
      expose: 'export' as const,
      topRef: true,
      jsDoc: 'extended' as const,
      functions: 'hide' as const,
      encodeRefs: true,
    };
    const parser = this.tjs.createParser(this.program, config);
    const formatter = this.tjs.createFormatter(config);
    const generator = new this.tjs.SchemaGenerator(this.program, parser, formatter, config);

    for (const [key, ref] of unique) {
      try {
        const { name, arrayDepth } = parseTypeName(ref.type);
        const file = path.resolve(this.baseDir, ref.from);
        const sourceFile = this.program.getSourceFile(file);
        if (!sourceFile) throw new Error(`file not found: ${file}`);
        const node = findExportedDeclaration(ts, checker, sourceFile, name);
        if (!node) throw new Error(`"${name}" is not exported from ${ref.from}`);
        let schema = generator.createSchemaFromNodes([node]) as Record<string, unknown>;
        for (let i = 0; i < arrayDepth; i++) {
          const { $schema, definitions, ...item } = schema;
          schema = { $schema, definitions, type: 'array', items: item };
        }
        schemas[key] = schema;
      } catch (e) {
        errors[key] = e instanceof Error ? e.message : String(e);
      }
    }

    return { schemas, errors, durationMs: Date.now() - started };
  }

  private compilerOptions(): TS.CompilerOptions {
    const ts = this.ts;
    const defaults: TS.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      skipLibCheck: true,
      noEmit: true,
    };
    if (!this.tsconfigPath) return defaults;
    const parsed = ts.getParsedCommandLineOfConfigFile(this.tsconfigPath, {}, {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
      },
    });
    return { ...(parsed?.options ?? defaults), noEmit: true, skipLibCheck: true };
  }
}

/** `Post[][]` → `{ name: 'Post', arrayDepth: 2 }`; `Array<Post>` is also accepted. */
export function parseTypeName(type: string): { name: string; arrayDepth: number } {
  let name = type.trim();
  let arrayDepth = 0;
  for (;;) {
    if (name.endsWith('[]')) {
      name = name.slice(0, -2).trim();
      arrayDepth++;
    } else {
      const m = /^Array<(.+)>$/.exec(name);
      if (!m) break;
      name = m[1].trim();
      arrayDepth++;
    }
  }
  return { name, arrayDepth };
}

function findExportedDeclaration(
  ts: typeof TS,
  checker: TS.TypeChecker,
  sourceFile: TS.SourceFile,
  name: string,
): TS.Node | undefined {
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (!moduleSymbol) return undefined;
  let symbol = checker.getExportsOfModule(moduleSymbol).find((s) => s.getName() === name);
  if (!symbol) return undefined;
  if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  return symbol.declarations?.find(
    (d) =>
      ts.isInterfaceDeclaration(d) ||
      ts.isTypeAliasDeclaration(d) ||
      ts.isEnumDeclaration(d) ||
      ts.isClassDeclaration(d),
  );
}
