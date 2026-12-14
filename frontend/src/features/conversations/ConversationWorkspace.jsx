import { translateWorkspace as t } from './workspaceLanguage.js';
import { useLanguage } from '../../app/useLanguage.js';
import { useLocation, useNavigate } from 'react-router';
import { WORKSPACE_PATHS } from '../../app/workspaceRoutes.js';
import useScrollIndicator from '../../components/useScrollIndicator.js';
import FriendsWorkspace from '../friends/FriendsWorkspace.jsx';
import useFriends from '../friends/hooks/useFriends.js';
import SettingsWorkspace from '../settings/SettingsWorkspace.jsx';
import useProfile from '../profile/hooks/useProfile.js';
import ProfilePanel from '../profile/ProfilePanel.jsx';
import useAppearance from '../settings/hooks/useAppearance.js';
import usePreferences from '../settings/hooks/usePreferences.js';
import { useEffect, useId, useRef, useState } from 'react';
import { CallHistory, CallLauncher, CallPopup } from '../calls/CallWorkspace.jsx';
import useCallWindow from '../calls/useCallWindow.js';
import usePreviewCalls from '../calls/usePreviewCalls.js';
import useServerCalls from '../calls/useServerCalls.js';
import useCallTone from '../calls/useCallTone.js';
import useConversations from './hooks/useConversations.js';
import useWorkspaceSocket from './hooks/useWorkspaceSocket.js';
import useConversationTyping from './hooks/useConversationTyping.js';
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
  const friends = useFriends();
  const contacts = friends.friends.map((user) => ({ ...user, name: user.displayName }));
  const socket = useRef(null);
  const chat = useConversations(contacts, tab === 'chat', socket, friends.nicknames);
  useWorkspaceSocket(chat.remote, (frame) => {
    const { type, data } = frame;
    serverCalls.receive(frame);
    if (type === 'workspace.disconnected') chat.invalidateHistoryCheckpoints();
    if (type === 'workspace.connected' || type.startsWith('friend.')) friends.refresh();
    if (type === 'presence.updated') friends.receivePresence(data);
    if (type === 'workspace.connected') chat.resyncSocket();
    if (type === 'ack' || type === 'error') chat.receivePinResponse(frame);
    if (type === 'workspace.connected' || (type.startsWith('conversation.') && type !== 'conversation.read')) chat.refresh();
    if (type === 'conversation.read') chat.receiveRead(data);
    if (type === 'typing.updated') typing.receiveTyping(data);
    if (type === 'message.new') chat.receiveMessage(data);
    if (type === 'message.recalled') { chat.receiveRecall(data); chat.refresh(); }
    if (type === 'message.updated') chat.receiveUpdate?.(data);
    if (type === 'message.hidden') chat.receiveHidden?.(data);
    if (type === 'user.nickname.updated') friends.receiveNickname?.(data);
  }, socket);
  const serverCalls = useServerCalls(socket, chat);
  const previewCalls = usePreviewCalls();
  const calls = chat.remote ? serverCalls : previewCalls;
  const callWindow = useCallWindow(calls.current, calls);
  const currentCall = calls.current;
  const enableCallAudio = useCallTone(currentCall, chat.remote, socket);
  const latestCall = calls.history[0];
  const recordedCall = useRef(null);
  const showScrollbar = useScrollIndicator();
  const sidebarNoticeTimers = useRef(new Map());
  const { profile, saveProfile } = useProfile();
  const [filter, setFilter] = useState('');
  const [friendQuery, setFriendQuery] = useState('');
  const [archived, setArchived] = useState(() => Boolean(chat.active?.archived));
  const [mobileChat, setMobileChat] = useState(() => Boolean(chat.active));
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
  const [demoPins, setPins] = useState({});
  const [unlocked, setUnlocked] = useState({});
  const pins = chat.remote ? Object.fromEntries(chat.people.filter((person) => person.isLocked).map((person) => [person.id, true])) : demoPins;
  const [pinAction, setPinAction] = useState(null);
  const [rowAction, setRowAction] = useState(null);
  const [replyToId, setReplyToId] = useState(null);
  const [messageDialog, setMessageDialog] = useState(null);
  const profileRelationship = friends.getUser(viewedProfile?.id)?.relationship;
  const profileIsFriend = profileRelationship === 'friend';
  const profileIsBlocked = profileRelationship === 'blocked';
  const mutualGroups = viewedProfile ? chat.people.filter((person) => person.type === 'group'
    && person.members?.some((member) => member.id === viewedProfile.id)) : [];
  const isUnlocked = (id) => chat.remote ? chat.hasUnlock(id) : unlocked[id];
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
  const typing = useConversationTyping(socket, chat.remote && tab === 'chat' && !isLocked && !activeContactBlocked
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
    if (!chat.remote || !chat.active?.id) return;
    setMobileChat(true);
    setArchived(Boolean(chat.active.archived && !chat.active.pinned));
  }, [chat.remote, chat.active?.id]);
  const activeChatId = chat.active?.id;
  useEffect(() => {
    if (tab !== 'chat' || !activeChatId) return;
    const narrowWindow = window.matchMedia('(max-width: 1023px)');
    const openActiveChat = (event) => { if (event.matches) setMobileChat(true); };
    narrowWindow.addEventListener('change', openActiveChat);
    return () => narrowWindow.removeEventListener('change', openActiveChat);
  }, [tab, activeChatId]);
  useEffect(() => {
    if (!viewedProfileId || !friends.remote) return;
    const controller = new AbortController();
    friends.loadProfile(viewedProfileId, controller.signal).then((user) => {
      if (user && !controller.signal.aborted) {
        setViewedProfile((current) => current?.id === user.id ? { ...current, ...user } : current);
      }
    });
    return () => controller.abort();
  }, [viewedProfileId, friends.remote]);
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
    if (!latestCall || recordedCall.current === latestCall.id) return;
    recordedCall.current = latestCall.id;
    chat.recordCall(latestCall);
  }, [latestCall, chat.recordCall]);

  useEffect(() => {
    const pendingNotices = sidebarNoticeTimers.current;
    return () => {
      for (const { timer } of pendingNotices.values()) clearTimeout(timer);
      pendingNotices.clear();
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
    if (await chat.leaveGroup() === false) return;
    setDetailsRequested(false);
    setMobileChat(false);
    setReplyToId(null);
    closeSearch();
    setJumpTarget(null);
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
    friends.setNickname(person.id, nickname);
    chat.updateConversation({ nickname }, person.id);
  }

  function updateActiveConversation(change) {
    if (chat.active?.type !== 'group' && 'nickname' in change) {
      renameFriend(chat.active, change.nickname);
      return;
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
    if (chat.remote) enableCallAudio();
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
    if (activeContactBlocked || !await chat.sendMessage(files, replySource?.id)) return false;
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
    const snapshot = chat.deleteMessage(id, conversationId);
    if (!snapshot) return;
    if (replyToId === id) setReplyToId(null);
    showSidebarNotice(t("Đã xóa tin nhắn ở phía bạn."), 'trash', { snapshot });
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
      if (chat.remote) chat.lock(id);
      else setUnlocked((current) => ({ ...current, [id]: false }));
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
    const { pin, currentPin, password } = credentials;
    const action = password !== undefined ? 'disable' : pinAction.action;
    if (chat.remote) {
      try { await chat.submitPin(action, id, credentials); }
      catch (failure) { return failure.message; }
      setPinAction(null);
      if (id === chat.active?.id) { closeSearch(); setJumpTarget(null); setDetailsRequested(false); }
      return '';
    }
    const entry = pins[id];
    if (action !== 'set' && entry?.blockedUntil > Date.now()) return t("Đã nhập sai 5 lần. Vui lòng thử lại sau 5 phút.");
    if (action !== 'set' && (action === 'change' ? currentPin : pin) !== entry?.code) {
      const attempts = (entry?.blockedUntil && entry.blockedUntil <= Date.now() ? 0 : entry?.attempts || 0) + 1;
      setPins((current) => ({ ...current, [id]: { ...entry, attempts, blockedUntil: attempts >= 5 ? Date.now() + 300000 : 0 } }));
      return attempts >= 5 ? t("Đã nhập sai 5 lần. Vui lòng thử lại sau 5 phút.") : t("Mã PIN chưa chính xác.");
    }
    if (action === 'set' || action === 'change') {
      setPins((current) => ({ ...current, [id]: { code: pin, attempts: 0 } }));
      setUnlocked((current) => ({ ...current, [id]: false }));
    } else if (action === 'disable') setPins((current) => { const next = { ...current }; delete next[id]; return next; });
    else {
      setUnlocked((current) => ({ ...current, [id]: true }));
      setPins((current) => ({ ...current, [id]: { ...entry, attempts: 0, blockedUntil: 0 } }));
    }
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
    if (searchOpen) setJumpTarget((target) => target && { ...target });
  }

  function jumpToMessage(id) {
    setJumpTarget({ id });
  }

  async function selectSearchResult(message) {
    await chat.revealMessage?.(message);
    if (window.matchMedia('(max-width: 1100px)').matches) closeSearch();
    jumpToMessage(message.id);
  }

  function jumpToPinnedMessage(id) {
    setShowPinList(false);
    jumpToMessage(id);
  }

  function dismissSidebarNotice(id, undo = false) {
    const pending = sidebarNoticeTimers.current.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    sidebarNoticeTimers.current.delete(id);
    if (pending.snapshot) {
      if (undo) chat.restoreHistory(pending.snapshot);
      else chat.discardHistory(pending.snapshot);
    }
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

  function showSidebarNotice(text, icon, { snapshot, workspaceFeedback = false, inProfile = false } = {}) {
    const id = snapshot?.messageId
      ? `message:${snapshot.id}:${snapshot.messageId}`
      : snapshot ? `history:${snapshot.id}` : workspaceFeedback ? 'feedback' : 'archive';
    const previous = sidebarNoticeTimers.current.get(id);
    clearTimeout(previous?.timer);
    const historyToRestore = previous?.snapshot
      ? { ...snapshot, history: [...previous.snapshot.history, ...snapshot.history],
        previousHiddenThrough: previous.snapshot.previousHiddenThrough ?? snapshot.previousHiddenThrough }
      : snapshot;
    const duration = snapshot ? 8000 : workspaceFeedback ? 4500 : 3500;
    const expiresAt = Date.now() + duration;
    const timer = setTimeout(() => dismissSidebarNotice(id), duration);
    sidebarNoticeTimers.current.set(id, { timer, snapshot: historyToRestore });
    setSidebarNotices((current) => [...current.filter((item) => item.id !== id), { id, text, icon, duration, expiresAt, canUndo: Boolean(snapshot), workspaceFeedback, inProfile }]);
  }

  function clearHistory() {
    const snapshot = chat.clearHistory();
    if (!snapshot) return;
    closeSearch();
    setJumpTarget(null);
    setImage(null);
    setReplyToId(null);
    showSidebarNotice(t("Đã xóa lịch sử trò chuyện."), 'trash', { snapshot });
  }

  const profileNotices = ownProfileOpen ? sidebarNotices.filter((item) => item.inProfile) : [];
  const workspaceNotices = sidebarNotices.filter((item) => (tab === 'chat' || item.workspaceFeedback) && !(ownProfileOpen && item.inProfile));

  const attachmentAccess = chat.remote ? {
    getUrl: chat.getAttachmentUrl,
    onDownloadError: (failure) => showWorkspaceNotice(failure.message || t("Không tải được tệp."), 'info'),
  } : null;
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
      unreadMessages={chat.people.reduce((total, person) => total + (person.unread ?? 0), 0)}
      pendingFriendRequests={friends.incoming.length} onTabChange={changeTab} onToggleTheme={toggleTheme} />
    {tab === 'settings' ? <SettingsWorkspace profile={profile} mobileAccount={mobileAccount} blockedUsers={friends.blocked} onUnblock={friends.unblockUser}
      theme={theme} onThemeChange={setTheme} preferences={preferences} onPreferenceChange={updatePreference} />
    : tab === 'friends' ? <FriendsWorkspace profileId={profile?.id} mobileAccount={mobileAccount} model={friends} groups={chat.people.filter((person) => person.type === 'group')}
      query={friendQuery} onQueryChange={setFriendQuery} searchGroups={chat.searchConversations} groupSearchRevision={chat.searchRevision} onOpenGroup={selectConversation} onGroupProfile={openProfile}
      onNotice={showWorkspaceNotice} onMessage={messageContact} onProfile={openProfile} onRename={renameFriend} /> : <>
    {tab === 'calls' ? <CallHistory history={calls.history} mobileAccount={mobileAccount} onRetry={(call) => startCall(call.person, call.type)} /> : <ConversationList
      profileId={profile?.id} mobileAccount={mobileAccount} historyFor={(id) => pins[id] && !isUnlocked(id) ? [] : chat.historyFor(id)}
      people={chat.people.map((person) => pins[person.id] ? { ...person, preview: t("Cuộc trò chuyện đã khóa") } : person)}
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
    <CallPopup call={currentCall} live={chat.remote} container={callWindow.container} dark={dark} profile={profile} onAccept={() => {
      if (chat.remote) callWindow.open(currentCall.type);
      calls.accept();
    }} onFinish={finishCall}
      onToggle={calls.toggle} onBack={calls.dismiss} onRetry={() => startCall(currentCall.person, currentCall.type)} />
    <WorkspaceNotices items={workspaceNotices} onUndo={(id) => dismissSidebarNotice(id, true)} />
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
    {pinAction && <ConversationPin key={pinAction.id + pinAction.action} action={pinAction.action} allowPassword={chat.remote}
      onClose={() => setPinAction(null)} onSubmit={submitPin} />}
    {rowAction && <MuteConversationDialog
      onClose={() => setRowAction(null)}
      onMute={(until) => {
        muteConversation(rowAction.person, until);
        setRowAction(null);
      }} />}
  </div></AttachmentAccess.Provider>;
}
