import { useState } from 'react';
import { getSession } from '../../../lib/session.js';
import { isDemoSession } from '../../auth/demoAccount.js';
import { createDemoChat } from '../../conversations/chatModel.js';
import useServerFriends from './useServerFriends.js';

export default function useFriends() {
  const demo = isDemoSession(getSession());
  const local = useDemoFriends(demo);
  const remote = useServerFriends(!demo);
  return demo ? local : remote;
}

function useDemoFriends(demo) {
  const [directory, setDirectory] = useState(() => {
    if (!demo) return [];
    const demoContacts = createDemoChat().people.filter((person) => person.type !== 'group');
    return [...demoContacts,
      { id: 'demo-trang', name: 'Thu Trang', username: 'thutrang' },
      { id: 'demo-minhchau', name: 'Minh Châu', username: 'minhchau', relationship: 'request_received' },
      { id: 'demo-khanhly', name: 'Khánh Ly', username: 'khanhly', relationship: 'request_sent' },
      { id: 'demo-ducnam', name: 'Đức Nam', username: 'ducnam', relationship: 'none' },
      { id: 'demo-baolong', name: 'Bảo Long', username: 'baolong', relationship: 'blocked' },
    ].map((person) => ({
      id: person.id,
      displayName: person.name,
      username: person.username,
      email: person.username + '@scall.local',
      bio: person.bio,
      isOnline: person.isOnline,
      relationship: person.relationship ?? 'friend',
    }));
  });
  const friends = directory.filter((user) => user.relationship === 'friend');
  const incoming = directory.filter((user) => user.relationship === 'request_received');
  const outgoing = directory.filter((user) => user.relationship === 'request_sent');
  const blocked = directory.filter((user) => user.relationship === 'blocked');

  function changeRelationship(userId, expected, relationship) {
    setDirectory((current) => current.map((user) => user.id === userId && user.relationship === expected ? {
      ...user,
      relationship,
      friendRequestId: undefined,
    } : user));
  }
  function searchUsers(query) {
    const search = query.trim().toLocaleLowerCase();
    if (!search || search.length > 100) return [];
    const username = search.replace(/^@(?=.)/, '');
    return directory.filter((user) => user.relationship !== 'blocked' && (
      user.username?.toLocaleLowerCase().includes(username)
      || user.email?.toLocaleLowerCase().includes(search)
    )).slice(0, 20);
  }

  function setNickname(userId, nickname) {
    setDirectory((current) => current.map((user) => user.id === userId ? { ...user, nickname } : user));
  }

  function sendRequest(person) {
    setDirectory((current) => {
      const existing = current.find((user) => user.id === person.id);
      const request = { relationship: 'request_sent', friendRequestId: `local-request-${person.id}` };
      if (!existing) return [...current, { ...person, displayName: person.displayName || person.name, ...request }];
      if (existing.relationship !== 'none') return current;
      return current.map((user) => user.id === person.id ? { ...user, ...request } : user);
    });
  }

  function blockUser(person) {
    setDirectory((current) => {
      const user = current.find((entry) => entry.id === person.id);
      if (user?.relationship === 'blocked') return current;
      if (user) return current.map((entry) => entry.id === person.id
        ? { ...entry, relationship: 'blocked', friendRequestId: undefined }
        : entry);
      return [...current, {
        id: person.id, displayName: person.displayName || person.name, username: person.username,
        avatarUrl: person.avatarUrl, bio: person.bio, relationship: 'blocked',
      }];
    });
  }

  return {
    friends, incoming, outgoing, blocked, searchUsers, setNickname,
    getUser: (id) => directory.find((user) => user.id === id),
    isBlocked: (id) => directory.some((user) => user.id === id && user.relationship === 'blocked'),
    sendRequest,
    acceptRequest: (id) => changeRelationship(id, 'request_received', 'friend'),
    rejectRequest: (id) => changeRelationship(id, 'request_received', 'none'),
    cancelRequest: (id) => changeRelationship(id, 'request_sent', 'none'),
    removeFriend: (id) => changeRelationship(id, 'friend', 'none'),
    blockUser,
    unblockUser: (id) => changeRelationship(id, 'blocked', 'none'),
  };
}
