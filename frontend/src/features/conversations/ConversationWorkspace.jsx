import { translateWorkspace as t } from './workspaceLanguage.js';
import { useLanguage } from '../../app/useLanguage.js';
import { useLocation, useNavigate } from 'react-router';
import { WORKSPACE_PATHS } from '../../app/workspaceRoutes.js';
import useScrollIndicator from '../../components/useScrollIndicator.js';
import FriendsWorkspace from '../friends/FriendsWorkspace.jsx';
import useServerFriends from '../friends/hooks/useServerFriends.js';
import SettingsWorkspace from '../settings/SettingsWorkspace.jsx';
import useProfile from '../profile/hooks/useProfile.js';
import ProfilePanel from '../profile/ProfilePanel.jsx';
import useAppearance from '../settings/hooks/useAppearance.js';
import usePreferences from '../settings/hooks/usePreferences.js';
import { useEffect, useId, useRef, useState } from 'react';
import { CallHistory, CallLauncher, CallPopup } from '../calls/CallWorkspace.jsx';
import useCallWindow from '../calls/useCallWindow.js';
import useServerCalls from '../calls/useServerCalls.js';
import useCallTone from '../calls/useCallTone.js';
import useServerConversations from './hooks/useServerConversations.js';
import useWorkspaceSocket from './hooks/useWorkspaceSocket.js';
import useConversationTyping from './hooks/useConversationTyping.js';
import useMessageNotificationTone from './hooks/useMessageNotificationTone.js';
import ChatSidebar from './components/ChatSidebar.jsx';
import AccountMenu from './components/AccountMenu.jsx';
import ConversationList from './components/ConversationList.jsx';
import ChatHeader from './components/ChatHeader.jsx';
import MessageList from './components/MessageList.jsx';
import MessageComposer from './components/MessageComposer.jsx';
import { AttachmentAccess } from './components/ChatAttachments.jsx';
import MessageActionDialog from './components/MessageActionDialog.jsx';
import ActionIcon from './components/ConversationActionIcon.jsx';
import ConversationDetails from './components/ConversationDetails.jsx';
import GroupProfileDialog from './components/GroupProfileDialog.jsx';
import ContactProfileDialog from './components/ContactProfileDialog.jsx';
import ConversationSearch from './components/ConversationSearch.jsx';
import NewConversationDialog from './components/NewConversationDialog.jsx';
import ImageViewer from './components/ImageViewer.jsx';
import ConversationPin from './components/ConversationPin.jsx';
import MuteConversationDialog from './components/ConversationActionDialog.jsx';
import WorkspaceNotices from './components/WorkspaceNotices.jsx';
import { MessageMenu } from './components/MessageActions.jsx';
import { canUseGroupPermission, messageExcerpt, messageSender } from './chatModel.js';
import './ConversationWorkspace.css';
import './ChatEnhancements.css';
import './MessageActions.css';
import { copyImageToClipboard } from './chatClipboard.js';

async function copyMessageText(text) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* Try selection-based copying. */ }
  }
  const previousFocus = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
  document.body.append(field);
  field.select();
  try { return document.execCommand('copy'); } catch { return false; }
  finally { field.remove(); previousFocus?.focus({ preventScroll: true }); }
}

export default function ConversationWorkspace({ tab: routeTab }) {
  const { language } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const ownProfileOpen = routeTab === 'profile';
  const profileBackground = location.state?.profileBackground;
  const tab = ownProfileOpen ? profileBackground || 'chat' : routeTab;
  const backToFriends = routeTab === 'chat' && Boolean(location.state?.fromFriends);
  const [mobileChat, setMobileChat] = useState(false);
  const [narrowChat, setNarrowChat] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const chatVisible = tab === 'chat' && (!narrowChat || mobileChat || backToFriends);
  const friends = useServerFriends();
  const contacts = friends.friends.map((user) => ({ ...user, name: user.displayName }));
  const socket = useRef(null);
  const chat = useServerConversations(contacts, chatVisible, socket, friends.nicknames);
  useWorkspaceSocket(true, (frame) => {
    const { type, data } = frame;
    calls.receive(frame);
    if (type === 'workspace.disconnected') chat.invalidateHistoryCheckpoints();
    if (type === 'workspace.connected' || type.startsWith('friend.')) friends.refresh();
    if (type === 'presence.updated') friends.receivePresence(data);
    if (type === 'workspace.connected') chat.resyncSocket();
    if (type === 'ack' || type === 'error') chat.receivePinResponse(frame);
    if (type === 'workspace.connected' || (type.startsWith('conversation.') && type !== 'conversation.read')) chat.refresh();
    if (type === 'conversation.read') chat.receiveRead(data);
    if (type === 'typing.updated') typing.receiveTyping(data);
    if (type === 'message.new') {
      chat.receiveMessage(data);
      notifyIncomingMessage(data);
    }
    if (type === 'message.recalled') { chat.receiveRecall(data); chat.refresh(); }
    if (type === 'message.updated') chat.receiveUpdate?.(data);
    if (type === 'message.hidden') chat.receiveHidden?.(data);
    if (type === 'user.nickname.updated') friends.receiveNickname?.(data);
  }, socket);
  const calls = useServerCalls(socket, chat);
  const callWindow = useCallWindow(calls.current, calls);
  const currentCall = calls.current;
  const enableCallAudio = useCallTone(currentCall, true, socket);
  const playMessageTone = useMessageNotificationTone();
  const showScrollbar = useScrollIndicator();
  const sidebarNoticeTimers = useRef(new Map());
  const notifiedMessages = useRef(new Map());
  const desktopNotices = useRef(new Map());
  const noticeContext = useRef(null);
  const { profile, saveProfile } = useProfile();
  const [filter, setFilter] = useState('');
  const [friendQuery, setFriendQuery] = useState('');
  const [archived, setArchived] = useState(() => Boolean(chat.active?.archived));
  const { theme, setTheme, dark } = useAppearance();
  const { preferences, updatePreference } = usePreferences();
  const [detailsRequested, setDetailsRequested] = useState(false);
  const [groupProfileId, setGroupProfileId] = useState(null);
  const pendingGroupPanel = useRef(null);
  const [groupPanelRequest, setGroupPanelRequest] = useState(null);
  const [showPinList, setShowPinList] = useState(false);
  const pinListId = useId();
  const pinListToggle = useRef(null);
  const friendMenuId = useId();
  const friendMenuToggle = useRef(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState('');
  const [jumpTarget, setJumpTarget] = useState(null);
  const [sidebarNotices, setSidebarNotices] = useState([]);
  const [newGroup, setNewGroup] = useState(null);
  const [image, setImage] = useState(null);
  const [viewedProfile, setViewedProfile] = useState(null);
  const viewedProfileId = viewedProfile?.id;
  const pins = Object.fromEntries(chat.people.filter((person) => person.isLocked).map((person) => [person.id, true]));
  const [pinAction, setPinAction] = useState(null);
  const [rowAction, setRowAction] = useState(null);
  const [replyToId, setReplyToId] = useState(null);
  const [messageDialog, setMessageDialog] = useState(null);
  const profileRelationship = friends.getUser(viewedProfile?.id)?.relationship;
  const profileIsFriend = profileRelationship === 'friend';
  const profileIsBlocked = profileRelationship === 'blocked';
  const mutualGroups = viewedProfile ? chat.people.filter((person) => person.type === 'group'
    && person.members?.some((member) => member.id === viewedProfile.id)) : [];
  const isUnlocked = chat.hasUnlock;
  const profileChatLocked = viewedProfile && pins[viewedProfile.id] && !isUnlocked(viewedProfile.id);
  const activeRelationship = friends.getUser(chat.active?.id)?.relationship;
  const activeContactBlocked = activeRelationship === 'blocked';
  const canSendInGroup = canUseGroupPermission(chat.active, profile?.id, 'sendMessages');
  const canPinMessages = canUseGroupPermission(chat.active, profile?.id, 'pinMessages');
  const activeCanCall = chat.active?.type !== 'group' && activeRelationship === 'friend';
  const showFriendPrompt = chat.active && chat.active.type !== 'group' && !activeContactBlocked && !activeCanCall;
  const requestSent = activeRelationship === 'request_sent';
  const requestReceived = activeRelationship === 'request_received';
  const isLocked = !!pins[chat.active?.id] && !isUnlocked(chat.active?.id);
  const typing = useConversationTyping(socket, tab === 'chat' && !isLocked && !activeContactBlocked
    ? chat.active?.conversationId : undefined, profile?.id);
  const typingContacts = typing.typingUsers.map((id) => chat.active?.type === 'group'
    ? chat.active.members?.find((member) => member.id === id) || friends.getUser(id) || { id }
    : chat.active);
  const [typingContact] = typingContacts;
  const typingName = typingContact?.nickname || typingContact?.name || typingContact?.displayName;
  const typingLabel = typing.typingUsers.length > 1
    ? t("{#} người đang soạn tin…", typing.typingUsers.length)
    : typingContact && (typingName ? t("{#} đang soạn tin…", typingName) : t("Đang soạn tin…"));
  const viewedGroup = chat.people.find((person) => person.id === groupProfileId && person.type === 'group');
  useEffect(() => {
    if (calls.error) {
      showWorkspaceNotice(calls.error, 'callOutgoing');
      calls.clearError();
    }
    if (chat.error) {
      showWorkspaceNotice(chat.error, 'info');
      chat.clearError();
    }
    if (friends.error) {
      showWorkspaceNotice(friends.error, 'info');
      friends.clearError();
    }
  }, [calls.error, chat.error, friends.error]);
  useEffect(() => {
    if (!chat.active?.id) return;
    setMobileChat(true);
    setArchived(Boolean(chat.active.archived && !chat.active.pinned));
  }, [chat.active?.id]);
  const activeChatId = chat.active?.id;
  useEffect(() => {
    const narrowWindow = window.matchMedia('(max-width: 1023px)');
    function openActiveChat(event) {
      setNarrowChat(event.matches);
      if (event.matches && tab === 'chat' && activeChatId) setMobileChat(true);
    }
    narrowWindow.addEventListener('change', openActiveChat);
    return () => narrowWindow.removeEventListener('change', openActiveChat);
  }, [tab, activeChatId]);
  useEffect(() => {
    noticeContext.current = {
      userId: profile?.id, people: chat.people, visibleId: chatVisible ? chat.active?.conversationId : null,
      selectConversation, getUser: friends.getUser,
    };
  });
  useEffect(() => {
    if (!viewedProfileId) return;
    const controller = new AbortController();
    friends.loadProfile(viewedProfileId, controller.signal).then((user) => {
      if (user && !controller.signal.aborted) {
        setViewedProfile((current) => current?.id === user.id ? { ...current, ...user } : current);
      }
    });
    return () => controller.abort();
  }, [viewedProfileId]);
  useEffect(() => {
    if (tab === 'friends') friends.refresh?.();
  }, [tab]);
  const viewedGroupLocked = viewedGroup && pins[viewedGroup.id] && !isUnlocked(viewedGroup.id);
  const canShowPanel = tab === 'chat' && Boolean(chat.active) && !isLocked;
  const detailsOpen = canShowPanel && !searchOpen && detailsRequested;
  // Server: danh sách ghim tải riêng (gồm cả tin cũ chưa tải lịch sử); bản demo: lọc từ lịch sử
  const pinnedMessages = chat.pinnedMessages ?? chat.history.filter((message) => message.pinnedAt && !message.recalled)
    .sort((a, b) => b.pinnedAt - a.pinnedAt);
  const [latestPin, ...otherPins] = pinnedMessages;
  const pinListOpen = showPinList && otherPins.length > 0;
  const replySource = chat.history.find((message) => message.id === replyToId && !message.recalled);
  const dialogConversationId = messageDialog?.conversationId;
  const dialogSharedLink = messageDialog?.sharedLink;
  const dialogMessage = dialogConversationId && (!pins[dialogConversationId] || isUnlocked(dialogConversationId))
    ? chat.historyFor(dialogConversationId).find((message) => message.id === messageDialog.id && !message.recalled) : undefined;
  const imageConversation = chat.people.find((person) => person.id === image?.conversationId);
  const imageGallery = imageConversation && (!pins[imageConversation.id] || isUnlocked(imageConversation.id))
    ? chat.historyFor(imageConversation.id).filter((message) => message.kind === 'image' && message.url && !message.recalled) : [];
  const viewedImage = image?.preview ?? imageGallery.find((message) => message.id === image?.id);

  useEffect(() => {
    if (!otherPins.length || isLocked) setShowPinList(false);
  }, [otherPins.length, isLocked]);

  // Tin cần nhảy tới (ghim, trích dẫn, kết quả tìm kiếm) nằm ngoài phần lịch sử đã tải: tải thêm các trang cũ hơn
  useEffect(() => {
    if (!jumpTarget || !chat.revealMessage || !chat.history.length) return;
    if (chat.history.some((message) => message.id === jumpTarget.id)) return;
    const serverId = Number(String(jumpTarget.id).split(':')[0]);
    if (serverId) chat.revealMessage({ id: jumpTarget.id, serverId });
  }, [jumpTarget, chat.history.length]);

  useEffect(() => {
    const pendingNotices = sidebarNoticeTimers.current;
    const notifications = desktopNotices.current;
    return () => {
      noticeContext.current = null;
      for (const { timer } of pendingNotices.values()) clearTimeout(timer);
      pendingNotices.clear();
      for (const notification of notifications.values()) notification.close();
      notifications.clear();
    };
  }, []);

  useEffect(() => {
    setFilter('');
    setSearchOpen(false);
    setMessageSearch('');
    if (tab !== 'chat') setJumpTarget(null);
    setDetailsRequested(Boolean(pendingGroupPanel.current));
    setGroupPanelRequest(pendingGroupPanel.current);
    pendingGroupPanel.current = null;
    setShowPinList(false);
    setNewGroup(null);
    setImage(null);
    setViewedProfile(null);
    setGroupProfileId(null);
    setPinAction(null);
    setRowAction(null);
    setReplyToId(null);
    setMessageDialog(null);
  }, [tab]);

  async function selectConversation(person, messageId) {
    calls.dismiss();
    if (await chat.selectConversation(person) === false) return;
    dismissSidebarNotice(`incoming:${person.conversationId}`);
    desktopNotices.current.get(person.conversationId)?.close();
    setMobileChat(true);
    if (tab !== 'chat') navigate(WORKSPACE_PATHS.chat, { state: tab === 'friends' ? { fromFriends: true } : undefined });
    else if (backToFriends) navigate(WORKSPACE_PATHS.chat, { replace: true });
    const visibleInPinnedSection = tab === 'chat' && person.archived && person.pinned;
    if (!visibleInPinnedSection) setArchived(Boolean(person.archived));
    setSearchOpen(false);
    setMessageSearch('');
    setJumpTarget(messageId ? { id: messageId } : null);
    setDetailsRequested(false);
    setShowPinList(false);
    setViewedProfile(null);
    setGroupProfileId(null);
    setNewGroup(null);
    setPinAction(null);
    setReplyToId(null);
    setMessageDialog(null);
  }
  async function leaveActiveGroup() {
    const groupName = chat.active?.name;
    if (!await chat.leaveGroup()) return;
    setDetailsRequested(false);
    setMobileChat(false);
    setReplyToId(null);
    closeSearch();
    setJumpTarget(null);
    showWorkspaceNotice(t("Bạn đã rời nhóm {#}.", groupName), 'check');
  }
  function changeTab() {
    setFilter('');
    setFriendQuery('');
    setMobileChat(false);
  }
  function openOwnProfile() {
    navigate({ pathname: WORKSPACE_PATHS.profile, search: location.search }, { state: { profileBackground: tab } });
  }

  function openGroupPanel(group, action) {
    const request = { groupId: group.id, action };
    if (tab !== 'chat') {
      pendingGroupPanel.current = request;
      selectConversation(group);
      return;
    }
    setGroupProfileId(null);
    closeSearch();
    setGroupPanelRequest(request);
    setDetailsRequested(true);
  }

  async function openProfile(person, initialConfirmation) {
    if (person.type === 'group') {
      if (chat.ensureConversation && !chat.people.some((item) => item.id === person.id)) {
        try { await chat.ensureConversation(person); }
        catch (failure) { showWorkspaceNotice(failure.message, 'info'); return; }
      }
      setGroupProfileId(person.id);
      chat.loadMembers?.(person);
      return;
    }
    const contact = friends.getUser(person.id);
    setViewedProfile({ ...person, ...contact, initialConfirmation });
  }
  function renameFriend(person, nickname) {
    return friends.setNickname(person.id, nickname);
  }

  function updateActiveConversation(change) {
    if (chat.active?.type !== 'group' && 'nickname' in change) {
      return renameFriend(chat.active, change.nickname);
    }
    return chat.updateConversation(change);
  }

  function messageContact(person) {
    const existing = chat.people.find((entry) => entry.id === person.id);
    selectConversation(existing ?? {
      id: person.id, name: person.displayName || person.name, nickname: person.nickname, avatar: person.avatar, avatarUrl: person.avatarUrl,
      username: person.username, bio: person.bio, isOnline: !!person.isOnline,
    });
  }
  function startCall(person, type) {
    if (!person || person.type === 'group' || friends.getUser(person.id)?.relationship !== 'friend') return;
    if (currentCall && currentCall.phase !== 'ended') {
      showWorkspaceNotice(t("Bạn đang có một cuộc gọi."), 'callOutgoing');
      return;
    }
    enableCallAudio();
    callWindow.open(type);
    calls.start(person, type);
  }
  function connectWith(person) {
    if (friends.getUser(person.id)?.relationship === 'request_received') friends.acceptRequest(person.id);
    else friends.sendRequest(person);
  }
  function finishCall(result) {
    calls.finish(result);
    calls.dismiss();
  }
  async function sendMessage(files) {
    if (activeContactBlocked) return false;
    setJumpTarget(null);
    if (!await chat.sendMessage(files, replySource?.id)) return false;
    setReplyToId(null);
    setArchived(false);
    return true;
  }
  function handleMessageAction(action, message, detail) {
    switch (action) {
      case 'reaction': chat.reactToMessage(message.id, detail); break;
      case 'pin': chat.pinMessage(message.id); break;
      case 'reply': if (canSendInGroup) setReplyToId(message.id); break;
      case 'copy':
        copyMessageText(message.text).then((copied) => showWorkspaceNotice(copied ? t("Đã sao chép tin nhắn.") : t("Không sao chép được tin nhắn."), 'copy'));
        break;
      case 'copy-image':
        copyImageToClipboard(detail).then((copied) => showWorkspaceNotice(copied ? t("Đã sao chép ảnh.") : t("Không sao chép được ảnh."), 'copy'));
        break;
      case 'recall': chat.recallMessage(message.id); break;
      case 'delete': {
        deleteMessageForMe(message.id, chat.active.id);
        break;
      }
      case 'forward': setMessageDialog({ id: message.id, conversationId: chat.active.id }); break;
    }
  }
  function deleteMessageForMe(id, conversationId) {
    if (!chat.deleteMessage(id, conversationId)) return;
    if (replyToId === id) setReplyToId(null);
  }

  function openImage(message, conversationId = chat.active?.id) {
    setImage(message.id ? { id: message.id, conversationId } : { preview: message, conversationId });
  }

  async function handleSharedMediaAction(action, { message, link }, photo) {
    if (action === 'copy') {
      if (message.kind === 'image' && !link) {
        handleMessageAction('copy-image', message, photo);
      } else if (link) {
        const copied = await copyMessageText(link.href);
        showWorkspaceNotice(copied ? t("Đã sao chép.") : t("Không sao chép được."), 'copy');
      }
    } else if (action === 'jump') {
      if (window.matchMedia('(max-width: 1100px)').matches) setDetailsRequested(false);
      jumpToMessage(message.id);
    } else if (action === 'forward' && link) {
      setMessageDialog({ id: message.id, conversationId: chat.active.id, sharedLink: link.href });
    } else {
      handleMessageAction(action, message);
    }
  }

  async function confirmForward(person) {
    if (!dialogMessage) return;
    const recipient = contacts.find((contact) => contact.id === person?.id);
    if (!recipient || !await chat.forwardMessage(dialogMessage.id, recipient, dialogConversationId, dialogSharedLink)) return;
    if (recipient.id === chat.active?.id) setArchived(false);
    setMessageDialog(null);
  }
  function requestPin(action, id = chat.active.id) {
    if (action === 'lock') {
      chat.lock(id);
      closeSearch(); setJumpTarget(null); setDetailsRequested(false);
    }
    else setPinAction({ action, id });
  }
  function closeMobileChat() {
    const id = chat.active?.id;
    if (id && pins[id] && isUnlocked(id)) requestPin('lock', id);
    setMobileChat(false);
    if (backToFriends) navigate(-1);
  }
  async function submitPin(credentials) {
    if (!pinAction) return '';
    const { id } = pinAction;
    const action = credentials.password !== undefined ? 'disable' : pinAction.action;
    try { await chat.submitPin(action, id, credentials); }
    catch (failure) { return failure.message; }
    setPinAction(null);
    if (id === chat.active?.id) { closeSearch(); setJumpTarget(null); setDetailsRequested(false); }
    return '';
  }
  function handleRowAction(type, person) {
    if (type === 'archive') {
      chat.updateConversation({ archived: !person.archived }, person.id);
      showSidebarNotice(
        person.archived ? t("Đã bỏ lưu trữ cuộc trò chuyện.") : t("Đã lưu trữ cuộc trò chuyện."),
        person.archived ? 'unarchive' : 'archive',
      );
    }
    if (type === 'pin') chat.updateConversation({ pinned: !person.pinned }, person.id);
    if (type === 'lock') requestPin(pins[person.id] ? 'disable' : 'set', person.id);
    if (type === 'mute' && person.muted) chat.updateConversation({ muted: false, mutedUntil: null }, person.id);
  }

  function muteConversation(person, until) {
    chat.updateConversation({ muted: until === null || until > Date.now(), mutedUntil: until }, person.id);
  }

  function toggleDetailsMute() {
    if (chat.active.muted) handleRowAction('mute', chat.active);
    else setRowAction({ type: 'mute', person: chat.active });
  }
  function closeSearch() {
    setSearchOpen(false);
    setMessageSearch('');
  }

  function jumpToMessage(id) {
    setJumpTarget({ id });
  }

  function selectSearchResult(message) {
    if (window.matchMedia('(max-width: 1100px)').matches) closeSearch();
    jumpToMessage(message.id);
  }

  function jumpToPinnedMessage(id) {
    setShowPinList(false);
    jumpToMessage(id);
  }

  function dismissSidebarNotice(id) {
    const pending = sidebarNoticeTimers.current.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    sidebarNoticeTimers.current.delete(id);
    setSidebarNotices((current) => current.filter((item) => item.id !== id));
  }

  async function saveOwnProfile(next, avatarFile) {
    await saveProfile(next, avatarFile);
    const message = avatarFile === null ? t("Đã xóa ảnh đại diện.") :
      avatarFile ? t("Đã cập nhật ảnh đại diện.") : t("Đã cập nhật hồ sơ.");
    showWorkspaceNotice(message, avatarFile ? 'camera' : 'check', true);
  }

  function showWorkspaceNotice(text, icon, inProfile = false) {
    showSidebarNotice(text, icon, { workspaceFeedback: true, inProfile });
  }

  async function notifyIncomingMessage({ message, locked }) {
    const context = noticeContext.current;
    const sender = message?.sender;
    if (!context?.userId || !sender || sender.id === context.userId || message.call || !['text', 'image', 'file'].includes(message.type)) return;
    const conversationId = message.conversationId;
    const messageId = Number(message.id);
    const known = context.people.find((person) => person.conversationId === conversationId);
    if (messageId <= (notifiedMessages.current.get(conversationId) ?? 0)) return;
    notifiedMessages.current.set(conversationId, messageId);
    if (!document.hidden && context.visibleId === conversationId) return;
    let person = known;
    if (!person) {
      try { person = await chat.ensureConversation({ conversationId }); }
      catch { return; }
    }
    const current = noticeContext.current;
    if (current?.userId !== context.userId || notifiedMessages.current.get(conversationId) !== messageId
      || (!document.hidden && current.visibleId === conversationId)) return;
    person = current.people.find((item) => item.conversationId === conversationId) ?? person;
    const senderContact = current.getUser(sender.id);
    const muted = person.muted && (person.mutedUntil == null || person.mutedUntil > Date.now());
    if (muted || senderContact?.relationship === 'blocked') return;
    const privateNotice = locked || person.isLocked;
    const senderName = senderContact?.nickname || sender.displayName;
    const title = privateNotice ? 'S-Call' : person.type === 'group' ? person.name : person.nickname || senderName;
    const preview = message.content?.trim() || (message.type === 'image' ? t("Đã gửi ảnh") : t("Đã gửi tệp"));
    const excerpt = [...preview.replace(/\s+/g, ' ')].slice(0, 140).join('');
    const text = privateNotice ? t("Bạn có tin nhắn mới.") : person.type === 'group' ? `${senderName}: ${excerpt}` : excerpt;
    const playedTone = playMessageTone();

    if (document.hidden) {
      if (window.Notification?.permission !== 'granted') return;
      try {
        const notifications = desktopNotices.current;
        notifications.get(conversationId)?.close();
        const notification = new Notification(title, {
          body: text, icon: '/favicon.svg', tag: 'scall-message-' + conversationId, silent: playedTone,
        });
        notifications.set(conversationId, notification);
        notification.onclose = () => {
          if (notifications.get(conversationId) === notification) notifications.delete(conversationId);
        };
        notification.onclick = () => {
          window.focus();
          notification.close();
          noticeContext.current?.selectConversation(person);
        };
      } catch { /* Some browsers support notifications only through a service worker. */ }
      return;
    }

    showSidebarNotice(text, 'message', {
      workspaceFeedback: true,
      incoming: { person, title, avatar: privateNotice ? null : { name: senderName, avatarUrl: sender.avatarUrl } },
    });
  }

  function showSidebarNotice(text, icon, { workspaceFeedback = false, inProfile = false, incoming } = {}) {
    const id = incoming ? `incoming:${incoming.person.conversationId}` : workspaceFeedback ? 'feedback' : 'archive';
    const previous = sidebarNoticeTimers.current.get(id);
    clearTimeout(previous?.timer);
    const duration = incoming ? 5000 : workspaceFeedback ? 4500 : 3500;
    const expiresAt = Date.now() + duration;
    const timer = setTimeout(() => dismissSidebarNotice(id), duration);
    sidebarNoticeTimers.current.set(id, { timer });
    setSidebarNotices((current) => [...current.filter((item) => item.id !== id), { id, text, icon, duration, expiresAt, workspaceFeedback, inProfile, incoming }]);
  }

  function clearHistory() {
    if (!chat.clearHistory()) return;
    closeSearch();
    setJumpTarget(null);
    setImage(null);
    setReplyToId(null);
  }

  const profileNotices = ownProfileOpen ? sidebarNotices.filter((item) => item.inProfile) : [];
  const workspaceNotices = sidebarNotices.filter((item) => (tab === 'chat' || item.workspaceFeedback) && !(ownProfileOpen && item.inProfile));
  if (tab === 'chat') workspaceNotices.push(...chat.deletionNotices.map(({ id, cutoff, expiresAt }) => ({
    id, expiresAt, icon: 'trash', canUndo: true, duration: Math.max(0, expiresAt - Date.now()),
    text: cutoff === undefined ? t("Đã xóa tin nhắn ở phía bạn.") : t("Đã xóa lịch sử trò chuyện."),
  })));

  const attachmentAccess = {
    getUrl: chat.getAttachmentUrl,
    onDownloadError: (failure) => showWorkspaceNotice(failure.message || t("Không tải được tệp."), 'info'),
  };
  const toggleTheme = () => setTheme(dark ? 'light' : 'dark');
  const mobileAccount = <AccountMenu mobile profile={profile} dark={dark} onToggleTheme={toggleTheme} onOpenProfile={openOwnProfile} />;
  return <AttachmentAccess.Provider value={attachmentAccess}><div lang={language} className={`chat-workspace user-workspace chat-font-${preferences.fontSize} ${dark ? 'chat-dark' : ''} ${tab === 'chat' && (mobileChat || (backToFriends && activeChatId)) ? 'chat-mobile-open' : ''} ${tab === 'calls' ? 'call-history-view' : ''} ${tab === 'friends' ? 'friends-active' : ''} ${tab === 'settings' ? 'settings-active' : ''}`} onScrollCapture={showScrollbar} onKeyDown={(event) => {
    if (event.key === 'Escape') {
      if (showPinList) {
        setShowPinList(false);
        pinListToggle.current?.focus();
        return;
      }
      if (searchOpen) closeSearch();
      else if (detailsOpen) setDetailsRequested(false);
      setNewGroup(null);
    }
  }}>
    <ChatSidebar tab={tab} dark={dark} profile={profile} onOpenProfile={openOwnProfile}
      unreadMessages={chat.listedPeople.reduce((total, person) => total + (person.unread ?? 0), 0)}
      pendingFriendRequests={friends.incoming.length} onTabChange={changeTab} onToggleTheme={toggleTheme} />
    {tab === 'settings' ? <SettingsWorkspace profile={profile} mobileAccount={mobileAccount} blockedUsers={friends.blocked} onUnblock={friends.unblockUser}
      theme={theme} onThemeChange={setTheme} preferences={preferences} onPreferenceChange={updatePreference} />
    : tab === 'friends' ? <FriendsWorkspace profileId={profile?.id} mobileAccount={mobileAccount} model={friends} groups={chat.people.filter((person) => person.type === 'group')}
      groupsLoading={chat.loading} query={friendQuery} onQueryChange={setFriendQuery} searchGroups={chat.searchConversations}
      groupSearchRevision={chat.searchRevision} onOpenGroup={selectConversation} onGroupProfile={openProfile}
      onNotice={showWorkspaceNotice} onMessage={messageContact} onProfile={openProfile} onRename={renameFriend} /> : <>
    {tab === 'calls' ? <CallHistory history={calls.history} mobileAccount={mobileAccount} onRetry={(call) => startCall(call.person, call.type)} /> : <ConversationList
      profileId={profile?.id} mobileAccount={mobileAccount} historyFor={(id) => pins[id] && !isUnlocked(id) ? [] : chat.historyFor(id)}
      people={chat.listedPeople.map((person) => pins[person.id] ? { ...person, preview: t("Cuộc trò chuyện đã khóa") } : person)}
      activeId={chat.active?.id} tab={tab} filter={filter} archived={archived} contacts={contacts} pins={pins} onSelect={selectConversation}
      onAction={handleRowAction} onMute={muteConversation} onNewGroup={() => setNewGroup({})} onFilterChange={setFilter}
      onToggleArchive={() => setArchived((current) => !current)} searchContacts={friends.searchFriends} searchConversations={chat.searchConversations}
      searchMessages={chat.searchMessages}
      searchRevisions={{ contacts: friends.searchRevision, conversations: chat.searchRevision }} />}
    <main className={`chat-main ${detailsOpen || (canShowPanel && searchOpen) ? 'chat-main-with-panel' : ''}`} aria-label={chat.active ? t("Cuộc trò chuyện với {#}", chat.active.name) : t("Tin nhắn")}>
      {tab === 'calls' ? <CallLauncher contacts={contacts} onCall={startCall} />
      : chat.active ? <>
      <ChatHeader key={`header-${chat.active.id}`} active={chat.active} detailsOpen={detailsOpen} searchOpen={searchOpen} onBack={closeMobileChat} backToFriends={backToFriends} onToggleDetails={() => { closeSearch(); setDetailsRequested(!detailsOpen); }} onToggleSearch={() => { if (searchOpen) closeSearch(); else setSearchOpen(true); }} onCall={activeCanCall ? (type) => startCall(chat.active, type) : undefined} onProfile={canShowPanel ? () => openProfile(chat.active) : undefined} />
      <div className="chat-body">
        {isLocked ? <div className="chat-locked"><ActionIcon name="lock" size={36} /><h2>{t("Cuộc trò chuyện đã khóa")}</h2><p>{t("Nhập mã PIN để xem tin nhắn.")}</p><button type="button" className="chat-action-primary" onClick={() => requestPin('unlock')}>{t("Mở khóa")}</button></div> : <div className="chat-thread-content">
          {showFriendPrompt && <div className="chat-pinned-area">
            <div className="chat-pinned-banner chat-friend-prompt" onKeyDown={(event) => {
              if (event.key === 'Escape' && event.currentTarget.querySelector(':popover-open')) event.stopPropagation();
            }}>
              <ActionIcon name="userPlus" />
              <span aria-live="polite">{requestSent ? t("Đã gửi yêu cầu kết bạn") : requestReceived ? t("Người này đã gửi yêu cầu kết bạn") : t("Gửi yêu cầu kết bạn tới người này")}</span>
              {!requestSent && <button type="button" className="chat-action-primary" onClick={() => connectWith(chat.active)}>{requestReceived ? t("Đồng ý") : t("Gửi kết bạn")}</button>}
              <button ref={friendMenuToggle} type="button" className="chat-message-action" popoverTarget={friendMenuId} aria-label={t("Tùy chọn kết bạn")}><ActionIcon name="more" /></button>
              <div id={friendMenuId} popover="auto" className="chat-message-popover chat-friend-menu" onBeforeToggle={(event) => {
                if (event.newState !== 'open') return;
                const trigger = friendMenuToggle.current.getBoundingClientRect();
                event.currentTarget.style.top = `${trigger.bottom + 6}px`;
                event.currentTarget.style.right = `${Math.max(8, window.innerWidth - trigger.right)}px`;
              }}>
                <button type="button" className="chat-details-danger" popoverTarget={friendMenuId} popoverTargetAction="hide"
                  onClick={() => openProfile(chat.active, 'block')}><ActionIcon name="block" />{t("Chặn tin nhắn và cuộc gọi")}</button>
              </div>
            </div>
          </div>}
          {latestPin && <div className="chat-pinned-area">
            <div className="chat-pinned-banner">
              {pinListOpen ? <h2 className="chat-pinned-menu-heading">{t("Danh sách ghim (")}{pinnedMessages.length})</h2>
              : <button type="button" className="chat-pinned-message" onClick={() => jumpToPinnedMessage(latestPin.id)} title={t("Đến tin nhắn đã ghim")}>
                <ActionIcon name="message" />
                <span><strong>{t("Tin nhắn")}</strong><span>{messageSender(latestPin, chat.active)}: {messageExcerpt(latestPin)}</span></span>
              </button>}
              {otherPins.length > 0 && <button ref={pinListToggle} type="button" className="chat-pinned-count" aria-expanded={pinListOpen}
                aria-label={pinListOpen ? t("Thu gọn danh sách ghim") : undefined} aria-controls={pinListId} onClick={() => setShowPinList((open) => !open)}>
                {pinListOpen ? <>{t("Thu gọn ")}<ActionIcon name="chevron" /></> : `+${otherPins.length} ghim`}
              </button>}
              {!pinListOpen && <MessageMenu message={latestPin} onAction={handleMessageAction} pinnedOnly canPin={canPinMessages} />}
            </div>
            {otherPins.length > 0 && <ul id={pinListId} className="chat-pinned-list" aria-label={t("Tin nhắn đã ghim")} hidden={!pinListOpen}>
              {pinnedMessages.map((message) => <li key={message.id}>
                <button type="button" className="chat-pinned-message" onClick={() => {
                  pinListToggle.current?.focus({ preventScroll: true });
                  jumpToPinnedMessage(message.id);
                }}>
                  <ActionIcon name="message" />
                  <span><strong>{t("Tin nhắn")}</strong><span>{messageSender(message, chat.active)}: {messageExcerpt(message)}</span></span>
                </button>
                <MessageMenu message={message} onAction={handleMessageAction} pinnedOnly canPin={canPinMessages} />
              </li>)}
            </ul>}
          </div>}
          <MessageList active={chat.active} history={chat.history} searchOpen={searchOpen} jumpTarget={jumpTarget} onAction={handleMessageAction}
            onJumpComplete={(target) => setJumpTarget((current) => current === target ? null : current)}
            unreadMessageId={chat.unreadMessageId} groupReadCursors={chat.groupReadCursors}
            typingLabel={typingLabel} typingContacts={typingContacts}
            loadOlder={chat.canLoadOlder ? chat.loadOlder : undefined} historyError={chat.historyError}
            onJump={jumpToMessage} onImage={openImage} onProfile={canShowPanel ? openProfile : undefined} canReply={!activeContactBlocked && canSendInGroup} canPin={canPinMessages}
            onCallAgain={activeCanCall ? (type) => startCall(chat.active, type) : undefined} />
        </div>}

      </div>
      {!isLocked && (activeContactBlocked
        ? <div className="chat-composer-wrap chat-blocked-composer"><p>{t("Bạn đã chặn tin nhắn và cuộc gọi của người này.")}</p><button type="button" onClick={() => openProfile(chat.active)}>{t("Xem tài khoản")}</button></div>
        : !canSendInGroup ? <div className="chat-composer-wrap chat-blocked-composer"><p>{t("Chỉ trưởng nhóm được gửi tin nhắn.")}</p></div>
        : <MessageComposer key={`composer-${chat.active.id}`} draft={chat.draft} onDraftChange={chat.setDraft} onSend={sendMessage} onImage={openImage}
          onTypingChange={typing.updateTyping} onStopTyping={typing.stopTyping}
          reply={replySource ? { id: replySource.id, sender: messageSender(replySource, chat.active), text: messageExcerpt(replySource) } : undefined} onCancelReply={() => setReplyToId(null)} />)}
      {detailsOpen && <ConversationDetails groupPanelRequest={groupPanelRequest} setGroupPanelRequest={setGroupPanelRequest} profile={profile} getRelationship={(id) => friends.getUser(id)?.relationship} onConnect={connectWith} key={chat.active.id} active={chat.active} history={chat.history} contacts={contacts} hasPin={!!pins[chat.active.id]} onClose={() => setDetailsRequested(false)} onUpdate={updateActiveConversation} onNotice={showWorkspaceNotice} onToggleArchive={() => handleRowAction('archive', chat.active)} onToggleMute={toggleDetailsMute} onNewGroup={() => setNewGroup({ memberId: chat.active.type === 'group' ? undefined : chat.active.id })} onClearHistory={clearHistory} onLeaveGroup={leaveActiveGroup} onPin={requestPin} onImage={openImage} onMediaAction={handleSharedMediaAction} onProfile={openProfile} onOwnProfile={openOwnProfile} />}
      {canShowPanel && searchOpen && <ConversationSearch key={chat.active.id} active={chat.active} history={chat.history} profile={profile} query={messageSearch} onQuery={setMessageSearch} onClose={closeSearch} onSelect={selectSearchResult} searchHistory={chat.searchHistory} />}
      </> : <div className="chat-conversation-start"><h2>{t("Chọn một cuộc trò chuyện")}</h2><p>{t("Chọn một người bạn để bắt đầu nhắn tin.")}</p></div>}
    </main>
    </>}
    {dialogMessage && <MessageActionDialog key={dialogMessage.id} message={dialogSharedLink ? { text: dialogSharedLink } : dialogMessage}
      contacts={contacts} onClose={() => setMessageDialog(null)} onConfirm={confirmForward} />}
    {ownProfileOpen && <ProfilePanel profile={profile} onSave={saveOwnProfile}
      feedback={profileNotices.length > 0 && <WorkspaceNotices items={profileNotices} inProfile />}
      onClose={() => {
      if (profileBackground) navigate(-1);
      else navigate(WORKSPACE_PATHS.chat, { replace: true });
    }} />}
    {viewedGroup && (tab === 'friends' || canShowPanel) && <GroupProfileDialog key={viewedGroup.id}
      group={viewedGroup} profile={profile} history={viewedGroupLocked ? [] : chat.historyFor(viewedGroup.id)}
      onAvatar={(file) => chat.updateGroupAvatar(file, viewedGroup.id)}
      onClose={() => setGroupProfileId(null)} onMessage={() => {
        if (tab === 'chat' && chat.active?.id === viewedGroup.id) setGroupProfileId(null);
        else selectConversation(viewedGroup);
      }} onPanelAction={(action) => openGroupPanel(viewedGroup, action)}
      onMemberProfile={(member) => {
        setGroupProfileId(null);
        if (member.id === profile?.id) openOwnProfile();
        else openProfile(member);
      }}
      onImage={(message) => { setGroupProfileId(null); openImage(message, viewedGroup.id); }} />}
    {viewedProfile && <ContactProfileDialog contact={viewedProfile} blocked={profileIsBlocked} initialConfirmation={viewedProfile.initialConfirmation} groups={mutualGroups} onGroup={selectConversation}
      images={profileChatLocked ? undefined : chat.historyFor(viewedProfile.id).filter((message) => message.kind === 'image' && message.url && !message.recalled)}
      onClose={() => setViewedProfile(null)} onImage={(message) => { setViewedProfile(null); openImage(message, viewedProfile.id); }}
      onMessage={!profileIsBlocked ? () => messageContact(viewedProfile) : undefined}
      onCall={profileIsFriend ? () => { setViewedProfile(null); startCall(viewedProfile, 'voice'); } : undefined}
      onConnect={() => connectWith(viewedProfile)}
      onDeclineRequest={profileRelationship === 'request_received' ? () => friends.rejectRequest(viewedProfile.id) : undefined}
      onCancelRequest={profileRelationship === 'request_sent' ? () => friends.cancelRequest(viewedProfile.id) : undefined}
      onToggleBlock={async () => {
        if (await (profileIsBlocked ? friends.unblockUser(viewedProfile.id) : friends.blockUser(viewedProfile)) === false) return;
        setViewedProfile(null);
      }}
      onRemove={profileIsFriend ? async () => {
        if (await friends.removeFriend(viewedProfile.id) === false) return;
        setViewedProfile(null);
      } : undefined} />}
    <CallPopup call={currentCall} container={callWindow.container} dark={dark} profile={profile} onAccept={() => {
      callWindow.open(currentCall.type);
      calls.accept();
    }} onFinish={finishCall}
      onToggle={calls.toggle} onBack={calls.dismiss} onRetry={() => startCall(currentCall.person, currentCall.type)} />
    <WorkspaceNotices items={workspaceNotices} onUndo={chat.undoDeletion} onDismiss={dismissSidebarNotice} onOpen={(item) => {
      dismissSidebarNotice(item.id);
      selectConversation(item.incoming.person);
    }} />
    {newGroup && <NewConversationDialog people={contacts} initialMemberId={newGroup.memberId} onClose={() => setNewGroup(null)} onCreateGroup={async (name, members, avatar) => { const group = await chat.createGroup(name, members, avatar); if (group) { setNewGroup(null); setMobileChat(true); navigate(WORKSPACE_PATHS.chat); setArchived(false); setDetailsRequested(false); closeSearch(); setJumpTarget(null); } }} />}
    {viewedImage && <ImageViewer image={viewedImage} conversation={imageConversation} gallery={imageGallery} profile={profile}
      onSelect={(message) => openImage(message, imageConversation.id)} onClose={() => setImage(null)}
      onShare={viewedImage.id ? () => {
        setImage(null);
        setMessageDialog({ id: viewedImage.id, conversationId: imageConversation.id });
      } : undefined}
      onJump={viewedImage.id ? () => {
        setImage(null);
        selectConversation(imageConversation, viewedImage.id);
      } : undefined}
      onRecall={viewedImage.id && viewedImage.mine ? () => {
        setImage(null);
        chat.recallMessage(viewedImage.id, imageConversation.id);
      } : undefined}
      onDelete={viewedImage.id ? () => {
        if (tab !== 'chat') selectConversation(imageConversation);
        else setImage(null);
        deleteMessageForMe(viewedImage.id, imageConversation.id);
      } : undefined} />}
    {pinAction && <ConversationPin key={pinAction.id + pinAction.action} action={pinAction.action} allowPassword
      onClose={() => setPinAction(null)} onSubmit={submitPin} />}
    {rowAction && <MuteConversationDialog
      onClose={() => setRowAction(null)}
      onMute={(until) => {
        muteConversation(rowAction.person, until);
        setRowAction(null);
      }} />}
  </div></AttachmentAccess.Provider>;
}
