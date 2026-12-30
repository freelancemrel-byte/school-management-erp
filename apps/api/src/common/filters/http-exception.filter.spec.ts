import { HttpExceptionFilter } from './http-exception.filter';

function run(exception: unknown, env: string) {
  process.env.NODE_ENV = env;
  const json = jest.fn();
  const res = { status: jest.fn().mockReturnValue({ json }) };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({ method: 'GET', url: '/api/v1/students?token=secret' }),
    }),
  };
  new HttpExceptionFilter().catch(exception, host as never);
  return json.mock.calls[0][0] as Record<string, unknown>;
}

describe('HttpExceptionFilter', () => {
  const orig = process.env.NODE_ENV;
  afterAll(() => { process.env.NODE_ENV = orig; });

  it('production 500s never leak internals or query strings', () => {
    const out = run(new Error('PrismaClientKnownRequestError: table "User" ...'), 'production');
    expect(out.statusCode).toBe(500);
    expect(out.message).toBe('Internal server error');
    expect(out.path).toBe('/api/v1/students');
    expect(JSON.stringify(out)).not.toContain('Prisma');
    expect(JSON.stringify(out)).not.toContain('secret');
  });

  it('prisma unique violations map to a generic 409', () => {
    const out = run(Object.assign(new Error('Unique constraint failed on email'), { code: 'P2002' }), 'production');
    expect(out.statusCode).toBe(409);
    expect(out.message).toBe('Unique constraint violation');
  });
});
