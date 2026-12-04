import { translateWorkspace as t } from '../../conversations/workspaceLanguage.js';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../app/providers/AuthProvider.jsx';
import { api } from '../../../lib/api.js';
import { getSession, saveSession } from '../../../lib/session.js';

export default function useProfile() {
  const { session } = useAuth();
  const [demoProfile, setDemoProfile] = useState(null);
  const version = useRef(0);
  const userId = session?.user?.id;
  const demo = session?.demo;
  const user = demo && demoProfile?.id === userId ? demoProfile : session?.user;
  const profile = { ...user, displayName: user?.displayName ?? '', bio: user?.bio ?? '', avatarUrl: user?.avatarUrl ?? '' };

  useEffect(() => {
    if (!userId || demo) return;
    const request = new AbortController();
    const initialVersion = version.current;
    api('/users/me', { signal: request.signal }).then((next) => {
      const current = getSession();
      if (!request.signal.aborted && version.current === initialVersion && current?.user.id === userId && next?.id === userId) {
        saveSession({ ...current, user: { ...current.user, ...next } });
      }
    }).catch(() => { /* Keep the profile returned by login if the refresh fails. */ });
    return () => request.abort();
  }, [userId, demo]);

  async function saveProfile(next, avatarFile) {
    if (demo) { setDemoProfile(next); return; }
    version.current += 1;
    function applyProfile(update) {
      const current = getSession();
      if (current?.user.id !== userId) throw new Error(t("Phiên đăng nhập đã thay đổi."));
      saveSession({ ...current, user: { ...current.user, ...update } });
    }
    const { displayName, bio } = next;
    if (displayName !== profile.displayName || bio !== profile.bio) {
      const saved = await api('/users/me', { method: 'PATCH', body: { displayName, bio } });
      if (saved?.id !== userId) throw new Error(t("Phản hồi hồ sơ không hợp lệ."));
      applyProfile(saved);
    }
    if (avatarFile) {
      const body = new FormData();
      body.append('file', avatarFile);
      const saved = await api('/users/me/avatar', { method: 'PUT', body });
      if (saved?.id !== userId) throw new Error(t("Phản hồi ảnh đại diện không hợp lệ."));
      applyProfile(saved);
    } else if (avatarFile === null && profile.avatarUrl) {
      await api('/users/me/avatar', { method: 'DELETE' });
      applyProfile({ avatarUrl: null });
    }
    const personal = {};
    if (next.gender !== profile.gender) personal.gender = next.gender;
    if (next.dateOfBirth !== profile.dateOfBirth) personal.dateOfBirth = next.dateOfBirth;
    if (Object.keys(personal).length) applyProfile(personal);
  }

  return { profile, saveProfile };
}
