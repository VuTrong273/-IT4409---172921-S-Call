const demoUsers = [
  ['minhlinh', 'Nguyễn Minh Linh', 'active', true],
  ['quanghuy', 'Trần Quang Huy', 'active', true],
  ['hoaian', 'Phạm Hoài An', 'active', false],
  ['minhchau', 'Vũ Minh Châu', 'active', true],
  ['thutrang', 'Lê Thu Trang', 'deactivated', false],
  ['baolong', 'Đỗ Bảo Long', 'banned', false],
  ['khanhly', 'Trịnh Khánh Ly', 'active', false],
  ['ducnam', 'Đặng Đức Nam', 'active', true],
  ['phuonganh', 'Bùi Phương Anh', 'active', false],
  ['giahan', 'Phan Gia Hân', 'active', false],
  ['ducanh', 'Hoàng Đức Anh', 'active', true],
  ['anhthu', 'Ngô Anh Thư', 'active', false],
];

function paginate(items, { page = 1, pageSize = 10 }) {
  return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize,
    totalItems: items.length, totalPages: Math.ceil(items.length / pageSize) };
}

export function createDemoAdminApi(actor) {
  const now = Date.now();
  let nextAdminId = 1;
  const users = demoUsers.map(([username, displayName, status, isOnline], index) => ({
    id: username, username, displayName, email: `${username}@example.test`, status, isOnline, role: 'user',
    createdAt: new Date(now - (index + 1) * 86_400_000).toISOString(),
    lastSeenAt: new Date(now - (index + 1) * 900_000).toISOString(),
    banReason: status === 'banned' ? 'Đăng tin rác' : null,
  }));
  users.push(
    { id: 'frontend-demo-admin', username: 'demo_admin', displayName: 'Admin Demo', email: 'demo_admin@scall.local', role: 'admin', status: 'active', createdAt: users.at(-1).createdAt },
    { id: 'support_admin', username: 'support_admin', displayName: 'Admin hỗ trợ', email: 'support@example.test', role: 'admin', status: 'active', createdAt: users.at(-1).createdAt },
  );
  const logs = [
    { id: 2, action: 'user.ban', actor: users.at(-1), target: users[5], ipAddress: '192.0.2.12', metadata: { reason: users[5].banReason }, createdAt: new Date(now - 3600_000).toISOString() },
    { id: 1, action: 'admin.create', actor: { id: 'frontend-demo-superadmin', displayName: 'Super Admin Demo' }, target: users.at(-1), ipAddress: '192.0.2.15', createdAt: new Date(now - 7200_000).toISOString() },
  ];
  if (actor.role === 'super_admin') {
    users.push({ ...actor, status: 'active', createdAt: users[0].createdAt });
    record('auth.super_admin_login');
  }

  function record(action, target, metadata) {
    logs.unshift({ id: (logs[0]?.id ?? 0) + 1, actor, target, action, metadata, ipAddress: null, createdAt: new Date().toISOString() });
  }

  function changeUser(id, allowedRole, expectedStatus, action, update, metadata) {
    const index = users.findIndex((user) => user.id === id);
    const user = users[index];
    if (!user || user.role !== allowedRole || !expectedStatus.includes(user.status) || (allowedRole === 'admin' && actor.role !== 'super_admin')) {
      throw new Error('Thao tác này không khả dụng.');
    }
    if (update) users[index] = { ...user, ...update };
    record(action, user, metadata);
    return users[index];
  }

  const anonymize = () => ({
    status: 'deleted', isOnline: false, displayName: 'Người dùng đã xóa', email: '', username: '', deletedAt: new Date().toISOString(),
  });
  return {
    async stats() {
      const activeUsers = users.filter(({ role, status }) => role === 'user' && status !== 'deleted');
      return { totalUsers: activeUsers.length, onlineUsers: activeUsers.filter((user) => user.isOnline).length,
        totalGroups: 8, totalMessages: 3842, totalFiles: 326, storageBytes: 247_463_936 };
    },
    async users(filters) {
      const keyword = filters.q?.toLocaleLowerCase().trim();
      const items = users.filter((user) => user.role === filters.role &&
        (!filters.status || user.status === filters.status) &&
        (!filters.from || user.createdAt >= filters.from) && (!filters.to || user.createdAt <= filters.to) &&
        (!keyword || [user.displayName, user.username, user.email].some((value) => value.toLocaleLowerCase().includes(keyword))));
      // Giống API: givenName = từ cuối của tên hiển thị, so theo thứ tự chữ cái tiếng Việt
      const collator = new Intl.Collator('vi');
      const givenName = (user) => user.displayName.trim().split(/\s+/).at(-1);
      const byGivenName = (a, b) => collator.compare(givenName(a), givenName(b)) || collator.compare(a.displayName, b.displayName) || a.username.localeCompare(b.username);
      const sorts = {
        username: (a, b) => a.username.localeCompare(b.username),
        givenName: byGivenName,
        '-givenName': (a, b) => byGivenName(b, a),
      };
      items.sort(sorts[filters.sort] ?? ((a, b) => b.createdAt.localeCompare(a.createdAt)));
      return paginate(items, filters);
    },
    async user(id) { return users.find((user) => user.id === id); },
    async audit(filters) {
      if (actor.role !== 'super_admin') throw new Error('Thao tác này không khả dụng.');
      return paginate(logs.filter((log) => (!filters.action || log.action === filters.action) &&
        (!filters.actorId || log.actor?.id === filters.actorId) &&
        (!filters.from || log.createdAt >= filters.from) && (!filters.to || log.createdAt <= filters.to)), filters);
    },
    async ban(id, { reason }) {
      return changeUser(id, 'user', ['active', 'deactivated'], 'user.ban',
        { status: 'banned', isOnline: false, banReason: reason, bannedAt: new Date().toISOString() }, { reason });
    },
    async unban(id) {
      return changeUser(id, 'user', ['banned'], 'user.unban', { status: 'active', banReason: null, bannedAt: null });
    },
    async deleteUser(id) {
      changeUser(id, 'user', ['active', 'deactivated', 'banned'], 'user.delete', anonymize());
    },
    async createAdmin(_id, { displayName, username, email }) {
      if (actor.role !== 'super_admin') throw new Error('Thao tác này không khả dụng.');
      if (users.some((user) => user.username.toLowerCase() === username.toLowerCase() || user.email.toLowerCase() === email.toLowerCase())) {
        throw new Error('Tên đăng nhập hoặc email đã được sử dụng.');
      }
      const user = { id: `admin-demo-${nextAdminId++}`, displayName, username, email, role: 'admin', status: 'active', createdAt: new Date().toISOString() };
      users.unshift(user);
      record('admin.create', user);
      return user;
    },
    async resetPassword(id) { changeUser(id, 'admin', ['active', 'deactivated', 'banned'], 'admin.password_reset'); },
    async deleteAdmin(id) { changeUser(id, 'admin', ['active', 'deactivated', 'banned'], 'admin.delete', anonymize()); },
  };
}
