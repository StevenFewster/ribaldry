import { relax, SchemaValidator } from './validator';

const todoSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $ref: '#/definitions/Todo',
  definitions: {
    Todo: {
      type: 'object',
      properties: {
        id: { type: 'number' },
        title: { type: 'string' },
        completed: { type: 'string' },
        status: { type: 'string', enum: ['open', 'done'] },
        meta: { type: 'object', additionalProperties: { type: 'string' } },
      },
      required: ['id', 'title', 'completed'],
      additionalProperties: false,
    },
  },
};

describe('SchemaValidator', () => {
  const v = new SchemaValidator();

  it('passes valid payloads', () => {
    const r = v.validate('todo', todoSchema, { id: 1, title: 'x', completed: 'yes' }, { strict: true, mode: 'errors' });
    expect(r).toEqual({ ok: true });
  });

  it('reports type, required and enum errors with paths', () => {
    const r = v.validate('todo', todoSchema, { id: '1', completed: true, status: 'nope' }, { strict: false, mode: 'errors' });
    expect(r.ok).toBe(false);
    const byPath = Object.fromEntries(r.errors!.map((e) => [e.path, e]));
    expect(byPath['/id']).toMatchObject({ keyword: 'type', expected: 'number', actual: '1' });
    expect(byPath['/title']).toMatchObject({ keyword: 'required' });
    expect(byPath['/completed'].message).toBe('expected string, got boolean');
    expect(byPath['/status']).toMatchObject({ keyword: 'enum', expected: ['open', 'done'] });
  });

  it('returns only ok in boolean mode', () => {
    const r = v.validate('todo', todoSchema, { id: 'x' }, { strict: false, mode: 'boolean' });
    expect(r).toEqual({ ok: false });
  });

  it('flags extra properties only in strict mode', () => {
    const payload = { id: 1, title: 'x', completed: 'y', extra: true };
    expect(v.validate('todo', todoSchema, payload, { strict: false, mode: 'errors' }).ok).toBe(true);
    const strict = v.validate('todo', todoSchema, payload, { strict: true, mode: 'errors' });
    expect(strict.errors).toEqual([expect.objectContaining({ path: '/extra', keyword: 'additionalProperties' })]);
  });

  it('collapses union branch noise into one error', () => {
    const schema = { anyOf: [{ type: 'string' }, { type: 'number' }] };
    const r = v.validate('u', schema, true, { strict: false, mode: 'errors' });
    expect(r.errors).toHaveLength(1);
    expect(r.errors![0].keyword).toBe('anyOf');
  });
});

describe('relax', () => {
  it('removes additionalProperties:false but keeps index-signature schemas', () => {
    const out = relax(todoSchema) as typeof todoSchema;
    expect('additionalProperties' in out.definitions.Todo).toBe(false);
    expect(out.definitions.Todo.properties.meta.additionalProperties).toEqual({ type: 'string' });
  });
});
