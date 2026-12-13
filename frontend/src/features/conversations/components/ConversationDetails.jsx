import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from './ChatPrimitives.jsx';
import { canUseGroupPermission, GROUP_MEMBER_PERMISSIONS, isGroupLeader, matchFriend, nextGroupLeader, sharedMessageLinks } from '../chatModel.js';
import ActionIcon from './ConversationActionIcon.jsx';
import ChatDialog from './ChatDialog.jsx';
import ConversationNameDialog from './ConversationNameDialog.jsx';
import NewConversationDialog from './NewConversationDialog.jsx';
import { ConversationMediaLibrary, mediaTabs, SharedMediaList } from './ConversationMedia.jsx';

function QuickAction({ icon, children, ...props }) {
  return <button type="button" {...props}>
    <span className="chat-detail-action-icon"><ActionIcon name={icon} /></span>
    <span>{children}</span>
  </button>;
}

function MemberActions({ member, onRemove }) {
  const id = useId();
  const trigger = useRef(null);
  const menu = useRef(null);

  function positionMenu(event) {
    if (event.newState !== 'open') return;
    const bounds = trigger.current.getBoundingClientRect();
    const popover = menu.current;
    const left = Math.max(8, bounds.right - popover.offsetWidth);
    const below = bounds.bottom + 4;
    const top = below + popover.offsetHeight <= window.innerHeight - 8
      ? below : bounds.top - popover.offsetHeight - 4;
    popover.style.left = `${left}px`;
    popover.style.top = `${Math.max(8, top)}px`;
  }

  return <div className="chat-group-member-actions">
    <button ref={trigger} type="button" className="chat-group-member-menu-toggle" popoverTarget={id}
      aria-label={t("Tùy chọn cho {#}", member.name)}><ActionIcon name="more" /></button>
    <div ref={menu} id={id} popover="auto" className="chat-message-popover chat-group-member-menu" onToggle={positionMenu}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation();
      }}>
      <button type="button" className="chat-details-danger" autoFocus onClick={() => {
        menu.current.hidePopover();
        onRemove();
      }}>
        <ActionIcon name="trash" />{t("Xóa khỏi nhóm")}</button>
    </div>
  </div>;
}

const permissionLabels = {
  editProfile: 'Đổi tên và ảnh đại diện nhóm',
  pinMessages: 'Ghim và bỏ ghim tin nhắn',
  sendMessages: 'Gửi tin nhắn',
};

export default function ConversationDetails({ active, history, contacts, profile, hasPin, onClose, onUpdate, onNotice, onToggleArchive, onToggleMute, onPin, onImage, onMediaAction, onNewGroup, onClearHistory, onProfile, onOwnProfile, onLeaveGroup, getRelationship, onConnect, groupPanelRequest, setGroupPanelRequest }) {
  const clearCancel = useRef(null);
  const memberToggle = useRef(null);
  const manageToggle = useRef(null);
  const memberSearchInput = useRef(null);
  const panelScroll = useRef(null);
  const memberBack = useRef(null);
  const mediaBack = useRef(null);
  const mediaOpener = useRef(null);
  const panelClose = useRef(null);
  const [dialog, setDialog] = useState(null);
  const [panelView, setPanelView] = useState('info');
  const membersOpen = panelView === 'members';
  const managementOpen = panelView === 'manage';
  const [memberQuery, setMemberQuery] = useState('');
  const [mediaOpen, setMediaOpen] = useState(false);
  const [mediaTab, setMediaTab] = useState('images');
  const media = { images: [], files: [], links: [] };
  for (const message of history) {
    if (message.recalled) continue;
    if (message.kind === 'image' && message.url) media.images.push({ message });
    if (message.kind === 'file' && message.url) media.files.push({ message });
    for (const link of sharedMessageLinks([message])) media.links.push({ message, link });
  }
  const isGroup = active.type === 'group';
  const isLeader = isGroupLeader(active, profile?.id);
  const canEditGroup = canUseGroupPermission(active, profile?.id, 'editProfile');
  const permissions = { ...GROUP_MEMBER_PERMISSIONS, ...active.memberPermissions };

  const members = active.members || [];
  const memberCount = active.memberCount ?? members.length + 1;
  const nextLeader = isLeader ? nextGroupLeader(active) : undefined;
  const memberSearch = memberQuery.trim().replace(/^@/, '').toLocaleLowerCase();
  const visibleMembers = members.filter((member) => matchFriend(member, memberSearch));
  const showOwnMember = matchFriend({ ...profile, name: t("Bạn") }, memberSearch)
    || matchFriend({ name: profile?.displayName }, memberSearch);
  const title = isGroup ? t("Thông tin nhóm") : t("Thông tin hội thoại");
  useLayoutEffect(() => {
    if (mediaOpen) mediaBack.current?.focus({ preventScroll: true });
    else if (mediaOpener.current) {
      const opener = mediaOpener.current;
      (opener.isConnected ? opener : panelClose.current)?.focus({ preventScroll: true });
      mediaOpener.current = null;
    }
  }, [mediaOpen]);

  useEffect(() => {
    if (groupPanelRequest?.groupId !== active.id) return;
    const { action } = groupPanelRequest;
    setGroupPanelRequest(null);
    setPanelView(action === 'members' || action === 'manage' ? action : 'info');
    if (action === 'members') {
      setMemberQuery('');
      panelScroll.current.scrollTop = 0;
      requestAnimationFrame(() => memberBack.current?.focus());
    } else if (action === 'manage') {
      panelScroll.current.scrollTop = 0;
      requestAnimationFrame(() => memberBack.current?.focus());
    } else if (action === 'images') {
      mediaOpener.current = panelClose.current;
      setMediaTab('images');
      setMediaOpen(true);
    } else {
      setDialog(action);
    }
  }, [groupPanelRequest, active.id, setGroupPanelRequest]);

  function showMembers() {
    setDialog(null);
    setMemberQuery('');
    setPanelView('members');
    panelScroll.current.scrollTop = 0;
    requestAnimationFrame(() => memberBack.current?.focus());
  }

  function showGroupInfo() {
    setPanelView('info');
    const returnTarget = managementOpen ? manageToggle : memberToggle;
    requestAnimationFrame(() => returnTarget.current?.focus());
  }

  function openGroupEditor() {
    setPanelView('manage');
    panelScroll.current.scrollTop = 0;
    requestAnimationFrame(() => memberBack.current?.focus());
  }
  const managementTitle = t("Quản lý nhóm");
  const panelTitle = managementOpen ? managementTitle : membersOpen ? t("Thành viên") : title;
  const mediaTitle = t("Nội dung đã chia sẻ");
  return <aside className="chat-details chat-side-panel" aria-label={mediaOpen ? mediaTitle : panelTitle}>
    <div className="chat-details-track" data-media-open={mediaOpen}>
    <div className="chat-details-pane" inert={mediaOpen}>
    <header className="chat-details-heading chat-panel-heading">
      {panelView !== 'info' && <button ref={memberBack} type="button" className="chat-group-members-back" aria-label={t("Quay lại thông tin nhóm")} onClick={showGroupInfo}><ActionIcon name="chevron" /></button>}
      <h2>{panelTitle}</h2>
      <button ref={panelClose} type="button" onClick={onClose} aria-label={t("Đóng thông tin")}>×</button>
    </header>
    <div ref={panelScroll} className="chat-panel-scroll" onScroll={(event) => {
      event.currentTarget.querySelector('.chat-group-member-menu:popover-open')?.hidePopover();
      event.currentTarget.querySelector('.chat-shared-media-menu:popover-open')?.hidePopover();
    }}>
    <div hidden={panelView !== 'info'}>
    <div className="chat-details-profile">
      {isGroup ? <button type="button" className="chat-profile-avatar-button" aria-label={t("Mở thông tin nhóm")} aria-haspopup="dialog" onClick={() => onProfile(active)}>
        {active.avatarUrl || active.avatar ? <Avatar contact={active} showPresence={false} /> :
        <div className="chat-group-mosaic" aria-label={t("Nhóm có {#} thành viên", memberCount)}>
          {[profile, ...members].slice(0, 3).map((person, index) => <Avatar key={person?.id || index} contact={person} showPresence={false} />)}
          <span>{memberCount}</span>
        </div>}
      </button> : (
        <button type="button" className="chat-profile-avatar-button" aria-label={t("Xem hồ sơ {#}", active.name)} aria-haspopup="dialog" onClick={() => onProfile(active)}>
          <Avatar contact={active} showPresence={false} />
        </button>
      )}
      <div className="chat-details-name">
        <h2>{active.nickname || active.name}</h2>
        {canEditGroup && <button type="button" className="chat-icon-button" title={isGroup ? t("Đổi tên nhóm") : t("Chỉnh sửa biệt danh")} aria-label={isGroup ? t("Đổi tên nhóm") : t("Chỉnh sửa biệt danh")} aria-haspopup="dialog" onClick={() => setDialog('name')}>
          <ActionIcon name="pencil" />
        </button>}
      </div>
    </div>
    <div className="chat-details-actions">
      <QuickAction icon={active.muted ? 'bellOff' : 'bell'} aria-haspopup={active.muted ? undefined : 'dialog'} onClick={onToggleMute}>
        {active.muted ? t("Bật thông báo") : t("Tắt thông báo")}
      </QuickAction>
      <QuickAction icon={active.pinned ? 'pinOff' : 'pin'} onClick={() => onUpdate({ pinned: !active.pinned })}>
        {active.pinned ? t("Bỏ ghim hội thoại") : t("Ghim hội thoại")}
      </QuickAction>
      {isGroup ? <>
        {isLeader && <QuickAction icon="userPlus" aria-haspopup="dialog" onClick={() => setDialog('add')}>{t("Thêm thành viên")}</QuickAction>}
        {isLeader && <QuickAction ref={manageToggle} icon="settings" onClick={openGroupEditor}>{managementTitle}</QuickAction>}
      </> : <QuickAction icon="group" aria-haspopup="dialog" onClick={onNewGroup}>{t("Tạo nhóm trò chuyện")}</QuickAction>}
    </div>
    {isGroup && <details className="chat-details-section" open>
      <summary className="chat-media-summary">{t("Thành viên nhóm")}<ActionIcon name="chevron" /></summary>
      <button ref={memberToggle} className="chat-details-command" type="button" onClick={() => showMembers()}>
        <ActionIcon name="users" />{memberCount}{t(" thành viên")}</button>
    </details>}
    {mediaTabs.map((tab) => <details key={tab.id} className="chat-details-section" open>
      <summary className="chat-media-summary">{t(tab.heading)}<ActionIcon name="chevron" /></summary>
      <SharedMediaList tab={tab} items={media[tab.id].slice(0, tab.id === 'images' ? 6 : 3)} onImage={onImage} onAction={onMediaAction} />
      {media[tab.id].length > 0 && <button type="button" className="chat-media-see-all" aria-label={t("Xem tất cả {#}", t(tab.label).toLocaleLowerCase())}
        onClick={(event) => {
          mediaOpener.current = event.currentTarget;
          setMediaTab(tab.id);
          setMediaOpen(true);
        }}>{t("Xem tất cả")}</button>}
    </details>)}
    <div className="chat-details-section">
      <button type="button" className="chat-details-command" onClick={() => onPin(hasPin ? 'disable' : 'set')}>
        <ActionIcon name="lock" />{hasPin ? t("Tắt khóa PIN") : t("Đặt khóa PIN")}
      </button>
      {hasPin && <button type="button" className="chat-details-command" onClick={() => onPin('change')}>
        <ActionIcon name="lock" />{t("Đổi mã PIN")}</button>}
      {hasPin && <button type="button" className="chat-details-command" onClick={() => onPin('lock')}>
        <ActionIcon name="lock" />{t("Khóa ngay")}</button>}
      <button type="button" className="chat-details-command" onClick={onToggleArchive}>
        <ActionIcon name={active.archived ? 'unarchive' : 'archive'} />
        {active.archived ? t("Bỏ lưu trữ cuộc trò chuyện") : t("Lưu trữ cuộc trò chuyện")}
      </button>
      <button type="button" className="chat-details-command chat-details-danger" disabled={!history.length} aria-haspopup="dialog" onClick={() => setDialog('clear')}>
        <ActionIcon name="trash" />{t("Xóa lịch sử trò chuyện")}</button>
    </div>
    {isGroup && <div className="chat-details-section">
      <button type="button" className="chat-details-command chat-details-danger" aria-haspopup="dialog" onClick={() => setDialog('leave')}>
        <ActionIcon name="leave" />{t("Rời nhóm")}</button>
    </div>}
    </div>
    {isGroup && <section className="chat-group-members-view" hidden={!membersOpen} aria-label={t("Thành viên nhóm")}>
      {isLeader && <button className="chat-group-members-add" type="button" aria-haspopup="dialog" onClick={() => setDialog('add')}>
        <ActionIcon name="userPlus" />{t("Thêm thành viên")}</button>}
      <div className="chat-panel-search-field" role="search">
        <ActionIcon name="search" />
        <input ref={memberSearchInput} type="search" aria-label={t("Tìm thành viên")} placeholder={t("Tìm thành viên…")} value={memberQuery}
          onChange={(event) => setMemberQuery(event.target.value)} />
      </div>
      <h3 className="chat-group-members-heading">{t("Danh sách thành viên (")}{memberCount})</h3>
      {!showOwnMember && visibleMembers.length === 0 && <p className="chat-group-members-empty" role="status">{t("Không tìm thấy thành viên.")}</p>}
      <ul className="chat-group-member-list">
        {showOwnMember && <li className="chat-member-row">
          <button type="button" className="chat-profile-avatar-button" aria-label={t("Xem hồ sơ của tôi")} aria-haspopup="dialog" onClick={onOwnProfile}>
            <Avatar contact={profile} showPresence={false} />
          </button>
          <span className="chat-member-name">{t("Bạn")}{isLeader && <small>{t("Trưởng nhóm")}</small>}</span>
        </li>}
        {visibleMembers.map((member) => <li key={member.id} className="chat-member-row">
          <button type="button" className="chat-profile-avatar-button" aria-label={t("Xem hồ sơ {#}", member.name)} aria-haspopup="dialog" onClick={() => onProfile(member)}>
            <Avatar contact={member} showPresence={false} />
          </button>
          <span className="chat-member-name">{member.name}{active.leaderId === member.id && <small>{t("Trưởng nhóm")}</small>}</span>
          {(getRelationship(member.id) ?? 'none') === 'none' && <button className="chat-group-member-connect" type="button" onClick={() => onConnect(member)}>{t("Kết bạn")}</button>}
          {isLeader && active.leaderId !== member.id && <MemberActions member={member} onRemove={async () => {
            if (await onUpdate({ members: members.filter((person) => person.id !== member.id) }) === false) return;
            onNotice(t("Đã xóa {#} khỏi nhóm.", member.name || member.displayName), 'trash');
            memberSearchInput.current?.focus();
          }} />}
        </li>)}
      </ul>
    </section>}
    {managementOpen && isLeader && <section className="chat-group-members-view chat-group-management-view" aria-label={managementTitle}>
      <div className="chat-group-form">
        <fieldset className="chat-group-permissions">
            <legend>{t("Cho phép thành viên:")}</legend>
            {Object.entries(permissionLabels).map(([permission, label]) => <label key={permission}>
              <span>{t(label)}</span>
              <input type="checkbox" checked={permissions[permission]} onChange={(event) => {
                onUpdate({ memberPermissions: { ...permissions, [permission]: event.target.checked } });
              }} />
            </label>)}
        </fieldset>
      </div>
    </section>}
    </div>
    </div>
    <div className="chat-details-pane" inert={!mediaOpen}>
      <header className="chat-details-heading chat-panel-heading">
        <button ref={mediaBack} type="button" className="chat-group-members-back" aria-label={t("Quay lại thông tin")} onClick={() => setMediaOpen(false)}>
          <ActionIcon name="chevron" />
        </button>
        <h2>{mediaTitle}</h2>
        <button type="button" onClick={onClose} aria-label={t("Đóng thông tin")}>×</button>
      </header>
      <ConversationMediaLibrary media={media} selected={mediaTab} visible={mediaOpen} active={active} history={history} profile={profile}
        onSelect={setMediaTab} onImage={onImage} onAction={onMediaAction} />
    </div>
    </div>
    {dialog === 'leave' && <ChatDialog title={t("Rời nhóm")} onClose={() => setDialog(null)} initialFocus={clearCancel} describedBy="chat-leave-description">
      <p id="chat-leave-description">{t("Bạn có muốn rời nhóm ")}<strong>{active.nickname || active.name}</strong>?
        {nextLeader && <> <strong>{nextLeader.name}</strong>{t(" sẽ trở thành trưởng nhóm.")}</>}
      </p>
      <div className="chat-dialog-actions">
        <button ref={clearCancel} type="button" className="chat-dialog-cancel" onClick={() => setDialog(null)}>{t("Hủy")}</button>
        <button type="button" className="chat-action-danger" onClick={onLeaveGroup}>{t("Rời nhóm")}</button>
      </div>
    </ChatDialog>}
    {dialog === 'add' && isLeader && <NewConversationDialog people={contacts}
      existingMembers={[{ ...profile, name: profile?.displayName || t("Bạn") }, ...members]} onClose={() => setDialog(null)}
      onAddMembers={async (selected) => {
        if (await onUpdate({ members: [...members, ...selected] }) === false) return;
        setDialog(null);
        const names = new Intl.ListFormat(workspaceLocale()).format(selected.map((member) => member.name || member.displayName));
        onNotice(t("Đã thêm {#} vào nhóm.", names), 'userPlus');
      }} />}
    {dialog === 'name' && <ConversationNameDialog name={active.name} nickname={active.nickname} isGroup={isGroup}
      onClose={() => setDialog(null)} onSave={async (value) => {
        if (await onUpdate(isGroup ? { name: value, nickname: '' } : { nickname: value }) === false) return;
        setDialog(null);
      }} />}
    {dialog === 'clear' && <ChatDialog title={t("Xóa lịch sử trò chuyện")} onClose={() => setDialog(null)} initialFocus={clearCancel} describedBy="chat-clear-description">
      <p id="chat-clear-description">{t("Bạn sẽ không còn thấy tin nhắn và tệp đã chia sẻ trong cuộc trò chuyện này.")}</p>
      <div className="chat-dialog-actions">
        <button ref={clearCancel} type="button" className="chat-dialog-cancel" onClick={() => setDialog(null)}>{t("Hủy")}</button>
        <button type="button" className="chat-action-danger" onClick={() => { onClearHistory(); setDialog(null); }}>{t("Xóa")}</button>
      </div>
    </ChatDialog>}
  </aside>;
}
