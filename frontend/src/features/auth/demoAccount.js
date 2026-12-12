// Vite replaces DEV with false in production builds.
export const demoAccount = import.meta.env.DEV ? {
  username: 'demo',
  email: 'demo@scall.local',
  password: 'ScallDemo123',
} : null;

export const isDemoSession = (session) => import.meta.env.DEV && session?.demo === true;

export function demoLogin(identifier, password) {
  if (!demoAccount) return null;
  const login = identifier.toLowerCase();
  const account = [
    { id: 'frontend-demo', username: demoAccount.username, email: demoAccount.email, displayName: 'Người dùng Demo', bio: 'Tài khoản xem thử giao diện', role: 'user' },
    { id: 'frontend-demo-admin', username: 'demo_admin', email: 'demo_admin@scall.local', displayName: 'Admin Demo', role: 'admin' },
    { id: 'frontend-demo-superadmin', username: 'demo_superadmin', email: 'demo_superadmin@scall.local', displayName: 'Super Admin Demo', role: 'super_admin' },
  ].find((user) => user.username === login || user.email === login);
  if (!account) return null;
  if (password !== demoAccount.password) throw new Error('Mật khẩu tài khoản demo chưa chính xác.');
  return {
    demo: true,
    tokens: { accessToken: 'frontend-demo', refreshToken: 'frontend-demo', tokenType: 'Bearer' },
    user: { ...account, avatarUrl: '' },
  };
}
