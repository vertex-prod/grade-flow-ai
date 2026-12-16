import { afterEach, describe, expect, it, vi } from 'vitest';

const getUser = vi.fn();
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { getUser } }) }));

const req = (headers: Record<string, string> = {}) => new Request('http://localhost/api/import', { method: 'POST', headers });

describe('the server only serves signed-in people', () => {
  afterEach(() => { vi.unstubAllEnvs(); getUser.mockReset(); });

  it('fails closed when the sign-in service is not set up', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ''); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    const { requireUser } = await import('@/server/core/guard');
    await expect(requireUser(req({ authorization: 'Bearer abc' }))).rejects.toMatchObject({ status: 503 });
  });

  it('refuses a request without a token, and a token the service does not accept', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_x');
    const { requireUser } = await import('@/server/core/guard');
    await expect(requireUser(req())).rejects.toMatchObject({ status: 401 });
    await expect(requireUser(req({ authorization: 'Basic abc' }))).rejects.toMatchObject({ status: 401 });
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid JWT' } });
    await expect(requireUser(req({ authorization: 'Bearer forged' }))).rejects.toMatchObject({ status: 401 });
    expect(getUser).toHaveBeenCalledWith('forged');
  });

  it('lets a valid token through', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_x');
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    const { requireUser } = await import('@/server/core/guard');
    await expect(requireUser(req({ authorization: 'Bearer good' }))).resolves.toBeUndefined();
  });
});

describe("each account's data stays its own", () => {
  it('clears everything in memory when the person changes or signs out', async () => {
    const { setState, getState, switchUser } = await import('@/lib/state/store');
    await switchUser('teacher-a', { name: 'Teacher A', email: 'a@school.edu' });
    setState({ students: [{ id: 1, name: 'A LEARNER' } as never], teacher: 'Teacher A' });
    expect(getState().students).toHaveLength(1);
    await switchUser('teacher-b', { name: 'Teacher B', email: 'b@school.edu' });
    expect(getState().students).toHaveLength(0);          // a new account starts empty
    expect(getState().teacher).not.toBe('Teacher A');
    expect(getState().profile.email).toBe('b@school.edu');
    setState({ students: [{ id: 2, name: 'B LEARNER' } as never] });
    await switchUser(null);
    expect(getState().students).toHaveLength(0);          // nobody signed in: nothing is kept in memory
    expect(getState().profile.email).toBe('');
  });
});

describe('password check', () => {
  it('asks for length, a letter, a number, and nothing obvious', async () => {
    const { checkPassword } = await import('@/lib/auth/password');
    expect(checkPassword('').score).toBe(0);
    expect(checkPassword('abc').acceptable).toBe(false);
    expect(checkPassword('abcdefgh').acceptable).toBe(false);        // no number
    expect(checkPassword('Password123').acceptable).toBe(false);     // a common password
    expect(checkPassword('juandelacruz1', ['Juan Dela Cruz', 'juan']).acceptable).toBe(false); // contains the person's name
    expect(checkPassword('Tulip-4-Maple').acceptable).toBe(true);
    expect(checkPassword('Tulip-4-Maple-River!').score).toBe(4);
  });
});
