import { translateWorkspace as t } from './workspaceLanguage.js';
import { useLanguage } from '../../app/useLanguage.js';
import { useLocation, useNavigate } from 'react-router';
import { WORKSPACE_PATHS } from '../../app/workspaceRoutes.js';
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
import useConversations from './hooks/useConversations.js';
import ChatSidebar from './components/ChatSidebar.jsx';
import ConversationList from './components/ConversationList.jsx';
import ChatHeader from './components/ChatHeader.jsx';
import MessageList from './components/MessageList.jsx';
import MessageComposer from './components/MessageComposer.jsx';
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
  const friends = useFriends();
  const contacts = friends.friends.map((user) => ({ ...user, name: user.displayName }));
  const chat = useConversations(contacts);
  const calls = usePreviewCalls();
  const callWindow = useCallWindow(calls.current, calls);
  const currentCall = calls.current;
  const latestCall = calls.history[0];
  const recordedCall = useRef(null);
  const scrollTimers = useRef(new Map());
  const sidebarNoticeTimers = useRef(new Map());
  const { profile, saveProfile } = useProfile();
  const [filter, setFilter] = useState('');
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
  const [pins, setPins] = useState({});
  const [unlocked, setUnlocked] = useState({});
  const [pinAction, setPinAction] = useState(null);
  const [rowAction, setRowAction] = useState(null);
  const [replyToId, setReplyToId] = useState(null);
  const [messageDialog, setMessageDialog] = useState(null);
  const profileRelationship = friends.getUser(viewedProfile?.id)?.relationship;
  const profileIsFriend = profileRelationship === 'friend';
  const profileIsBlocked = profileRelationship === 'blocked';
  const mutualGroups = viewedProfile ? chat.people.filter((person) => person.type === 'group'
    && person.members?.some((member) => member.id === viewedProfile.id)) : [];
  const profileChatLocked = viewedProfile && pins[viewedProfile.id] && !unlocked[viewedProfile.id];
  const activeRelationship = friends.getUser(chat.active?.id)?.relationship;
  const activeContactBlocked = activeRelationship === 'blocked';
  const canSendInGroup = canUseGroupPermission(chat.active, profile?.id, 'sendMessages');
  const canPinMessages = canUseGroupPermission(chat.active, profile?.id, 'pinMessages');
  const activeCanCall = chat.active?.type !== 'group' && activeRelationship === 'friend';
  const showFriendPrompt = chat.active && chat.active.type !== 'group' && !activeContactBlocked && !activeCanCall;
  const requestSent = activeRelationship === 'request_sent';
  const requestReceived = activeRelationship === 'request_received';
  const isLocked = !!pins[chat.active?.id] && !unlocked[chat.active?.id];
  const viewedGroup = chat.people.find((person) => person.id === groupProfileId && person.type === 'group');
  const viewedGroupLocked = viewedGroup && pins[viewedGroup.id] && !unlocked[viewedGroup.id];
  const canShowPanel = tab === 'chat' && Boolean(chat.active) && !isLocked;
  const detailsOpen = canShowPanel && !searchOpen && detailsRequested;
  const pinnedMessages = chat.history.filter((message) => message.pinnedAt && !message.recalled)
    .sort((a, b) => b.pinnedAt - a.pinnedAt);
  const [latestPin, ...otherPins] = pinnedMessages;
  const pinListOpen = showPinList && otherPins.length > 0;
  const replySource = chat.history.find((message) => message.id === replyToId && !message.recalled);
  const dialogConversationId = messageDialog?.conversationId;
  const dialogSharedLink = messageDialog?.sharedLink;
  const dialogMessage = dialogConversationId && (!pins[dialogConversationId] || unlocked[dialogConversationId])
    ? chat.historyFor(dialogConversationId).find((message) => message.id === messageDialog.id && !message.recalled) : undefined;
  const imageConversation = chat.people.find((person) => person.id === image?.conversationId);
  const imageGallery = imageConversation && (!pins[imageConversation.id] || unlocked[imageConversation.id])
    ? chat.historyFor(imageConversation.id).filter((message) => message.kind === 'image' && message.url && !message.recalled) : [];
  const viewedImage = image?.preview ?? imageGallery.find((message) => message.id === image?.id);

  useEffect(() => {
    if (!otherPins.length || isLocked) setShowPinList(false);
  }, [otherPins.length, isLocked]);

  useEffect(() => {
    if (!latestCall || recordedCall.current === latestCall.id) return;
    recordedCall.current = latestCall.id;
    chat.recordCall(latestCall);
  }, [latestCall, chat.recordCall]);

  useEffect(() => {
    const timers = scrollTimers.current;
    const pendingNotices = sidebarNoticeTimers.current;
    return () => {
      for (const [element, timer] of timers) {
        clearTimeout(timer);
        element.classList.remove('is-scrolling');
      }
      timers.clear();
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

  function selectConversation(person, messageId) {
    calls.dismiss();
    chat.selectConversation(person);
    setMobileChat(true);
    if (tab !== 'chat') navigate(WORKSPACE_PATHS.chat);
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
  function leaveActiveGroup() {
    chat.leaveGroup();
    setDetailsRequested(false);
    setMobileChat(false);
    setReplyToId(null);
    closeSearch();
    setJumpTarget(null);
  }
  function changeTab() {
    setFilter('');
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

  function openProfile(person, initialConfirmation) {
    if (person.type === 'group') {
      setGroupProfileId(person.id);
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
    chat.updateConversation(change);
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
  function sendMessage(files) {
    if (activeContactBlocked || !chat.sendMessage(files, replySource?.id)) return false;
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

  function confirmForward(person) {
    if (!dialogMessage) return;
    const recipient = contacts.find((contact) => contact.id === person?.id);
    if (!recipient || !chat.forwardMessage(dialogMessage.id, recipient, dialogConversationId, dialogSharedLink)) return;
    if (recipient.id === chat.active?.id) setArchived(false);
    setMessageDialog(null);
  }
  function requestPin(action, id = chat.active.id) {
    if (action === 'lock') { setUnlocked((current) => ({ ...current, [id]: false })); closeSearch(); setJumpTarget(null); setDetailsRequested(false); }
    else setPinAction({ action, id });
  }
  function submitPin(pin) {
    if (!pinAction) return '';
    const { id, action } = pinAction;
    const entry = pins[id];
    if (action !== 'set' && entry?.blockedUntil > Date.now()) return t("Đã nhập sai 5 lần. Vui lòng thử lại sau 5 phút.");
    if (action !== 'set' && pin !== entry?.code) {
      const attempts = (entry?.blockedUntil && entry.blockedUntil <= Date.now() ? 0 : entry?.attempts || 0) + 1;
      setPins((current) => ({ ...current, [id]: { ...entry, attempts, blockedUntil: attempts >= 5 ? Date.now() + 300000 : 0 } }));
      return attempts >= 5 ? t("Đã nhập sai 5 lần. Vui lòng thử lại sau 5 phút.") : t("Mã PIN chưa chính xác.");
    }
    if (action === 'set') {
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

  function selectSearchResult(id) {
    if (window.matchMedia('(max-width: 1100px)').matches) closeSearch();
    jumpToMessage(id);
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
      ? { ...snapshot, history: [...previous.snapshot.history, ...snapshot.history] }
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

  function showScrollbar(event) {
    const element = event.target;
    if (!(element instanceof HTMLElement)) return;
    const timers = scrollTimers.current;
    clearTimeout(timers.get(element));
    element.classList.add('is-scrolling');
    timers.set(element, setTimeout(() => {
      element.classList.remove('is-scrolling');
      timers.delete(element);
    }, 550));
  }

  const profileNotices = ownProfileOpen ? sidebarNotices.filter((item) => item.inProfile) : [];
  const workspaceNotices = sidebarNotices.filter((item) => (tab === 'chat' || item.workspaceFeedback) && !(ownProfileOpen && item.inProfile));

  return <div lang={language} className={`chat-workspace chat-font-${preferences.fontSize} ${dark ? 'chat-dark' : ''} ${tab === 'chat' && mobileChat ? 'chat-mobile-open' : ''} ${tab === 'calls' ? 'call-history-view' : ''} ${tab === 'friends' ? 'friends-active' : ''} ${tab === 'settings' ? 'settings-active' : ''}`} onScrollCapture={showScrollbar} onKeyDown={(event) => {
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
      pendingFriendRequests={friends.incoming.length} onTabChange={changeTab} onToggleTheme={() => setTheme(dark ? 'light' : 'dark')} />
    {tab === 'settings' ? <SettingsWorkspace profile={profile} blockedUsers={friends.blocked} onUnblock={friends.unblockUser}
      theme={theme} onThemeChange={setTheme} preferences={preferences} onPreferenceChange={updatePreference} />
    : tab === 'friends' ? <FriendsWorkspace profileId={profile?.id} model={friends} groups={chat.people.filter((person) => person.type === 'group')} onOpenGroup={selectConversation} onGroupProfile={openProfile} onNotice={showWorkspaceNotice} onMessage={messageContact} onProfile={openProfile} onRename={renameFriend} /> : <>
    {tab === 'calls' ? <CallHistory history={calls.history} onRetry={(call) => startCall(call.person, call.type)} /> : <ConversationList profileId={profile?.id} historyFor={(id) => pins[id] && !unlocked[id] ? [] : chat.historyFor(id)} people={chat.people.map((person) => pins[person.id] ? { ...person, preview: t("Cuộc trò chuyện đã khóa") } : person)} activeId={chat.active?.id} tab={tab} filter={filter} archived={archived} contacts={contacts} pins={pins} onSelect={selectConversation} onAction={handleRowAction} onMute={muteConversation} onNewGroup={() => setNewGroup({})} onFilterChange={setFilter} onToggleArchive={() => setArchived((current) => !current)} />}
    <main className={`chat-main ${detailsOpen || (canShowPanel && searchOpen) ? 'chat-main-with-panel' : ''}`} aria-label={chat.active ? t("Cuộc trò chuyện với {#}", chat.active.name) : t("Tin nhắn")}>
      {tab === 'calls' ? <CallLauncher contacts={contacts} onCall={startCall} />
      : chat.active ? <>
      <ChatHeader key={`header-${chat.active.id}`} active={chat.active} detailsOpen={detailsOpen} searchOpen={searchOpen} onBack={() => setMobileChat(false)} onToggleDetails={() => { closeSearch(); setDetailsRequested(!detailsOpen); }} onToggleSearch={() => { if (searchOpen) closeSearch(); else setSearchOpen(true); }} onCall={activeCanCall ? (type) => startCall(chat.active, type) : undefined} onProfile={canShowPanel ? () => openProfile(chat.active) : undefined} />
      <div className="chat-body">
        {isLocked ? <div className="chat-locked"><span aria-hidden="true">▣</span><h2>{t("Cuộc trò chuyện đã khóa")}</h2><p>{t("Nhập mã PIN để xem tin nhắn.")}</p><button type="button" className="chat-action-primary" onClick={() => requestPin('unlock')}>{t("Mở khóa")}</button></div> : <div className="chat-thread-content">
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
            onJump={jumpToMessage} onImage={openImage} onProfile={canShowPanel ? openProfile : undefined} canReply={!activeContactBlocked && canSendInGroup} canPin={canPinMessages}
            onCallAgain={activeCanCall ? (type) => startCall(chat.active, type) : undefined} />
        </div>}

      </div>
      {!isLocked && (activeContactBlocked
        ? <div className="chat-composer-wrap chat-blocked-composer"><p>{t("Bạn đã chặn tin nhắn và cuộc gọi của người này.")}</p><button type="button" onClick={() => openProfile(chat.active)}>{t("Xem tài khoản")}</button></div>
        : !canSendInGroup ? <div className="chat-composer-wrap chat-blocked-composer"><p>{t("Chỉ trưởng nhóm được gửi tin nhắn.")}</p></div>
        : <MessageComposer key={`composer-${chat.active.id}`} draft={chat.draft} onDraftChange={chat.setDraft} onSend={sendMessage} onImage={openImage}
          reply={replySource ? { id: replySource.id, sender: messageSender(replySource, chat.active), text: messageExcerpt(replySource) } : undefined} onCancelReply={() => setReplyToId(null)} />)}
      {detailsOpen && <ConversationDetails groupPanelRequest={groupPanelRequest} setGroupPanelRequest={setGroupPanelRequest} profile={profile} getRelationship={(id) => friends.getUser(id)?.relationship} onConnect={connectWith} key={chat.active.id} active={chat.active} history={chat.history} contacts={contacts} hasPin={!!pins[chat.active.id]} onClose={() => setDetailsRequested(false)} onUpdate={updateActiveConversation} onNotice={showWorkspaceNotice} onToggleArchive={() => handleRowAction('archive', chat.active)} onToggleMute={toggleDetailsMute} onNewGroup={() => setNewGroup({ memberId: chat.active.type === 'group' ? undefined : chat.active.id })} onClearHistory={clearHistory} onLeaveGroup={leaveActiveGroup} onPin={requestPin} onImage={openImage} onMediaAction={handleSharedMediaAction} onProfile={openProfile} onOwnProfile={openOwnProfile} />}
      {canShowPanel && searchOpen && <ConversationSearch key={chat.active.id} active={chat.active} history={chat.history} profile={profile} query={messageSearch} onQuery={setMessageSearch} onClose={closeSearch} onSelect={selectSearchResult} />}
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
      onToggleBlock={() => {
        if (profileIsBlocked) friends.unblockUser(viewedProfile.id);
        else friends.blockUser(viewedProfile);
        setViewedProfile(null);
      }}
      onRemove={profileIsFriend ? () => {
        friends.removeFriend(viewedProfile.id);
        setViewedProfile(null);
      } : undefined} />}
    <CallPopup call={currentCall} container={callWindow.container} dark={dark} profile={profile} onAccept={calls.accept} onFinish={finishCall}
      onToggle={calls.toggle} onBack={calls.dismiss} onRetry={() => startCall(currentCall.person, currentCall.type)} />
    <WorkspaceNotices items={workspaceNotices} onUndo={(id) => dismissSidebarNotice(id, true)} />
    {newGroup && <NewConversationDialog people={contacts} initialMemberId={newGroup.memberId} onClose={() => setNewGroup(null)} onCreateGroup={(name, members, avatar) => { const group = chat.createGroup(name, members, avatar); if (group) { setNewGroup(null); setMobileChat(true); navigate(WORKSPACE_PATHS.chat); setArchived(false); setDetailsRequested(false); closeSearch(); setJumpTarget(null); } }} />}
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
    {pinAction && <ConversationPin key={pinAction.id + pinAction.action} action={pinAction.action} onClose={() => setPinAction(null)} onSubmit={submitPin} />}
    {rowAction && <MuteConversationDialog
      onClose={() => setRowAction(null)}
      onMute={(until) => {
        muteConversation(rowAction.person, until);
        setRowAction(null);
      }} />}
  </div>;
}
