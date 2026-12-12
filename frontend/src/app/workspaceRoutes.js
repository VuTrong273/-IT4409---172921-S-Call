export const WORKSPACE_PATHS = {
  chat: '/app/chats',
  friends: '/app/friends',
  calls: '/app/calls',
  settings: '/app/settings',
  profile: '/app/profile',
};

export const ADMIN_PATH = '/admin';
export const isAdminRole = (role) => role === 'admin' || role === 'super_admin';
export const roleHome = (role) => isAdminRole(role) ? ADMIN_PATH : WORKSPACE_PATHS.chat;
