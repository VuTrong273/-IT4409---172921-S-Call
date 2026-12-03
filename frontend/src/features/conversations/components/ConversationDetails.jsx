import { useEffect, useId, useRef, useState } from 'react';
import { Avatar } from './ChatPrimitives.jsx';
import { canUseGroupPermission, formatFileSize, GROUP_MEMBER_PERMISSIONS, isGroupLeader, matchFriend, nextGroupLeader, sharedMessageLinks } from '../chatModel.js';
import ActionIcon from './ConversationActionIcon.jsx';
import ChatDialog from './ChatDialog.jsx';
import NewConversationDialog from './NewConversationDialog.jsx';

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
      aria-label={`Tùy chọn cho ${member.name}`}><ActionIcon name="more" /></button>
    <div ref={menu} id={id} popover="auto" className="chat-message-popover chat-group-member-menu" onToggle={positionMenu}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation();
      }}>
      <button type="button" className="chat-details-danger" autoFocus onClick={() => {
        menu.current.hidePopover();
        onRemove();
      }}>
        <ActionIcon name="trash" />Xóa khỏi nhóm
      </button>
    </div>
  </div>;
}

const permissionLabels = {
  editProfile: 'Đổi tên và ảnh đại diện nhóm',
  pinMessages: 'Ghim và bỏ ghim tin nhắn',
  sendMessages: 'Gửi tin nhắn',
};

export default function ConversationDetails({ active, history, contacts, profile, hasPin, onClose, onUpdate, onToggleArchive, onToggleMute, onPin, onImage, onNewGroup, onClearHistory, onProfile, onOwnProfile, onLeaveGroup, getRelationship, onConnect, groupPanelRequest, setGroupPanelRequest }) {
  const nameInput = useRef(null);
  const clearCancel = useRef(null);
  const memberToggle = useRef(null);
  const manageToggle = useRef(null);
  const memberSearchInput = useRef(null);
  const panelScroll = useRef(null);
  const memberBack = useRef(null);
  const imagesSection = useRef(null);
  const [dialog, setDialog] = useState(null);
  const [panelView, setPanelView] = useState('info');
  const membersOpen = panelView === 'members';
  const managementOpen = panelView === 'manage';
  const [memberQuery, setMemberQuery] = useState('');
  const [name, setName] = useState(active.name);
  const [allImages, setAllImages] = useState(false);
  const links = sharedMessageLinks(history);
  const images = history.filter((message) => message.kind === 'image' && message.url && !message.recalled);
  const files = history.filter((message) => message.kind === 'file' && message.url && !message.recalled);
  const isGroup = active.type === 'group';
  const isLeader = isGroupLeader(active, profile?.id);
  const canEditGroup = canUseGroupPermission(active, profile?.id, 'editProfile');
  const permissions = { ...GROUP_MEMBER_PERMISSIONS, ...active.memberPermissions };

  const members = active.members || [];
  const memberCount = members.length + 1;
  const nextLeader = isLeader ? nextGroupLeader(active) : undefined;
  const memberSearch = memberQuery.trim().replace(/^@/, '').toLocaleLowerCase();
  const visibleMembers = members.filter((member) => matchFriend(member, memberSearch));
  const showOwnMember = matchFriend({ ...profile, name: 'Bạn' }, memberSearch)
    || matchFriend({ name: profile?.displayName }, memberSearch);
  const title = isGroup ? 'Thông tin nhóm' : 'Thông tin hội thoại';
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
      setAllImages(true);
      requestAnimationFrame(() => {
        if (!imagesSection.current) return;
        imagesSection.current.open = true;
        imagesSection.current.querySelector('summary')?.focus();
      });
    } else {
      if (action === 'name') setName(active.name);
      setDialog(action);
    }
  }, [groupPanelRequest, active.id, active.name, setGroupPanelRequest]);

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
  function openNameEditor() {
    setName(isGroup ? active.name : active.nickname || '');
    setDialog('name');
  }

  function saveName(event) {
    event.preventDefault();
    const value = name.trim();
    if (isGroup && !value) return;
    onUpdate(isGroup ? { name: value, nickname: '' } : { nickname: value });
    setDialog(null);
  }
  const managementTitle = 'Quản lý nhóm';
  const panelTitle = managementOpen ? managementTitle : membersOpen ? 'Thành viên' : title;
  return <aside className="chat-details chat-side-panel" aria-label={panelTitle}>
    <header className="chat-details-heading chat-panel-heading">
      {panelView !== 'info' && <button ref={memberBack} type="button" className="chat-group-members-back" aria-label="Quay lại thông tin nhóm" onClick={showGroupInfo}><ActionIcon name="chevron" /></button>}
      <h2>{panelTitle}</h2>
      <button type="button" onClick={onClose} aria-label="Đóng thông tin">×</button>
    </header>
    <div ref={panelScroll} className="chat-panel-scroll" onScroll={(event) => {
      event.currentTarget.querySelector('.chat-group-member-menu:popover-open')?.hidePopover();
    }}>
    <div hidden={panelView !== 'info'}>
    <div className="chat-details-profile">
      {isGroup ? <button type="button" className="chat-profile-avatar-button" aria-label="Mở thông tin nhóm" aria-haspopup="dialog" onClick={() => onProfile(active)}>
        {active.avatarUrl || active.avatar ? <Avatar contact={active} showPresence={false} /> :
        <div className="chat-group-mosaic" aria-label={`Nhóm có ${memberCount} thành viên`}>
          {[profile, ...members].slice(0, 3).map((person, index) => <Avatar key={person?.id || index} contact={person} showPresence={false} />)}
          <span>{memberCount}</span>
        </div>}
      </button> : (
        <button type="button" className="chat-profile-avatar-button" aria-label={`Xem hồ sơ ${active.name}`} aria-haspopup="dialog" onClick={() => onProfile(active)}>
          <Avatar contact={active} showPresence={false} />
        </button>
      )}
      <div className="chat-details-name">
        <h2>{active.nickname || active.name}</h2>
        {canEditGroup && <button type="button" className="chat-icon-button" title={isGroup ? 'Đổi tên nhóm' : 'Chỉnh sửa biệt danh'} aria-label={isGroup ? 'Đổi tên nhóm' : 'Chỉnh sửa biệt danh'} aria-haspopup="dialog" onClick={openNameEditor}>
          <ActionIcon name="pencil" />
        </button>}
      </div>
    </div>
    <div className="chat-details-actions">
      <QuickAction icon={active.muted ? 'bellOff' : 'bell'} aria-haspopup={active.muted ? undefined : 'dialog'} onClick={onToggleMute}>
        {active.muted ? 'Bật thông báo' : 'Tắt thông báo'}
      </QuickAction>
      <QuickAction icon={active.pinned ? 'pinOff' : 'pin'} onClick={() => onUpdate({ pinned: !active.pinned })}>
        {active.pinned ? 'Bỏ ghim hội thoại' : 'Ghim hội thoại'}
      </QuickAction>
      {isGroup ? <>
        {isLeader && <QuickAction icon="userPlus" aria-haspopup="dialog" onClick={() => setDialog('add')}>Thêm thành viên</QuickAction>}
        {isLeader && <QuickAction ref={manageToggle} icon="settings" onClick={openGroupEditor}>{managementTitle}</QuickAction>}
      </> : <QuickAction icon="group" aria-haspopup="dialog" onClick={onNewGroup}>Tạo nhóm trò chuyện</QuickAction>}
    </div>
    {isGroup && <details className="chat-details-section" open>
      <summary className="chat-media-summary">Thành viên nhóm<ActionIcon name="chevron" /></summary>
      <button ref={memberToggle} className="chat-details-command" type="button" onClick={() => showMembers()}>
        <ActionIcon name="users" />{memberCount} thành viên
      </button>
    </details>}
    <details ref={imagesSection} className="chat-details-section" open><summary className="chat-media-summary">Ảnh đã chia sẻ<ActionIcon name="chevron" /></summary>{images.length ? <><div className={`chat-shared-images ${isGroup ? 'chat-group-gallery' : ''}`}>{(isGroup && !allImages ? images.slice(0, 8) : images).map((message) => <button type="button" key={message.id} onClick={() => onImage(message)} aria-label={`Xem ${message.name}`}><img src={message.url} alt={message.name} /></button>)}</div>{isGroup && images.length > 8 && <button className="chat-group-gallery-toggle" type="button" onClick={() => setAllImages(!allImages)}>{allImages ? 'Thu gọn' : 'Xem tất cả'}</button>}</> : <p className="chat-details-empty">Chưa có ảnh được chia sẻ.</p>}</details>
    <details className="chat-details-section" open><summary className="chat-media-summary">Tệp đã chia sẻ<ActionIcon name="chevron" /></summary>{files.length ? files.map((message) => <a className="chat-shared-file" key={message.id} href={message.url} download={message.name}><strong>{message.name}</strong><small>{formatFileSize(message.size)} · Tải xuống</small></a>) : <p className="chat-details-empty">Chưa có tệp được chia sẻ.</p>}</details>
    <details className="chat-details-section" open><summary className="chat-media-summary">Liên kết<ActionIcon name="chevron" /></summary>{links.length ? links.map((link) => <a key={link.id} className="chat-shared-file chat-shared-link" href={link.href} target="_blank" rel="noopener noreferrer"><strong>{link.hostname}</strong><small>{link.text}</small></a>) : <p className="chat-details-empty">Chưa có liên kết được chia sẻ trong hội thoại này.</p>}</details>
    <div className="chat-details-section">
      <button type="button" className="chat-details-command" onClick={() => onPin(hasPin ? 'disable' : 'set')}>
        <ActionIcon name="lock" />{hasPin ? 'Tắt khóa PIN' : 'Đặt khóa PIN'}
      </button>
      {hasPin && <button type="button" className="chat-details-command" onClick={() => onPin('lock')}>
        <ActionIcon name="lock" />Khóa ngay
      </button>}
      <button type="button" className="chat-details-command" onClick={onToggleArchive}>
        <ActionIcon name={active.archived ? 'unarchive' : 'archive'} />
        {active.archived ? 'Bỏ lưu trữ cuộc trò chuyện' : 'Lưu trữ cuộc trò chuyện'}
      </button>
      <button type="button" className="chat-details-command chat-details-danger" disabled={!history.length} aria-haspopup="dialog" onClick={() => setDialog('clear')}>
        <ActionIcon name="trash" />Xóa lịch sử trò chuyện
      </button>
    </div>
    {isGroup && <div className="chat-details-section">
      <button type="button" className="chat-details-command chat-details-danger" aria-haspopup="dialog" onClick={() => setDialog('leave')}>
        <ActionIcon name="leave" />Rời nhóm
      </button>
    </div>}
    </div>
    {isGroup && <section className="chat-group-members-view" hidden={!membersOpen} aria-label="Thành viên nhóm">
      {isLeader && <button className="chat-group-members-add" type="button" aria-haspopup="dialog" onClick={() => setDialog('add')}>
        <ActionIcon name="userPlus" />Thêm thành viên
      </button>}
      <div className="chat-panel-search-field" role="search">
        <ActionIcon name="search" />
        <input ref={memberSearchInput} type="search" aria-label="Tìm thành viên" placeholder="Tìm thành viên…" value={memberQuery}
          onChange={(event) => setMemberQuery(event.target.value)} />
      </div>
      <h3 className="chat-group-members-heading">Danh sách thành viên ({memberCount})</h3>
      {!showOwnMember && visibleMembers.length === 0 && <p className="chat-group-members-empty" role="status">Không tìm thấy thành viên.</p>}
      <ul className="chat-group-member-list">
        {showOwnMember && <li className="chat-member-row">
          <button type="button" className="chat-profile-avatar-button" aria-label="Xem hồ sơ của tôi" aria-haspopup="dialog" onClick={onOwnProfile}>
            <Avatar contact={profile} showPresence={false} />
          </button>
          <span className="chat-member-name">Bạn{isLeader && <small>Trưởng nhóm</small>}</span>
        </li>}
        {visibleMembers.map((member) => <li key={member.id} className="chat-member-row">
          <button type="button" className="chat-profile-avatar-button" aria-label={`Xem hồ sơ ${member.name}`} aria-haspopup="dialog" onClick={() => onProfile(member)}>
            <Avatar contact={member} showPresence={false} />
          </button>
          <span className="chat-member-name">{member.name}{active.leaderId === member.id && <small>Trưởng nhóm</small>}</span>
          {(getRelationship(member.id) ?? 'none') === 'none' && <button className="chat-group-member-connect" type="button" onClick={() => onConnect(member)}>Kết bạn</button>}
          {isLeader && active.leaderId !== member.id && <MemberActions member={member} onRemove={() => {
            onUpdate({ members: members.filter((person) => person.id !== member.id) });
            memberSearchInput.current?.focus();
          }} />}
        </li>)}
      </ul>
    </section>}
    {managementOpen && isLeader && <section className="chat-group-members-view chat-group-management-view" aria-label={managementTitle}>
      <div className="chat-group-form">
        <fieldset className="chat-group-permissions">
            <legend>Cho phép thành viên:</legend>
            {Object.entries(permissionLabels).map(([permission, label]) => <label key={permission}>
              <span>{label}</span>
              <input type="checkbox" checked={permissions[permission]} onChange={(event) => {
                onUpdate({ memberPermissions: { ...permissions, [permission]: event.target.checked } });
              }} />
            </label>)}
        </fieldset>
      </div>
    </section>}
    </div>
    {dialog === 'leave' && <ChatDialog title="Rời nhóm" onClose={() => setDialog(null)} initialFocus={clearCancel} describedBy="chat-leave-description">
      <p id="chat-leave-description">Bạn có muốn rời nhóm <strong>{active.nickname || active.name}</strong>?
        {nextLeader && <> <strong>{nextLeader.name}</strong> sẽ trở thành trưởng nhóm.</>}
      </p>
      <div className="chat-dialog-actions">
        <button ref={clearCancel} type="button" className="chat-dialog-cancel" onClick={() => setDialog(null)}>Hủy</button>
        <button type="button" className="chat-action-danger" onClick={onLeaveGroup}>Rời nhóm</button>
      </div>
    </ChatDialog>}
    {dialog === 'add' && isLeader && <NewConversationDialog people={contacts}
      existingMembers={[{ ...profile, name: profile?.displayName || 'Bạn' }, ...members]} onClose={() => setDialog(null)}
      onAddMembers={(selected) => {
        onUpdate({ members: [...members, ...selected] });
        setDialog(null);
      }} />}
    {dialog === 'name' && <ChatDialog title={isGroup ? 'Tên nhóm' : 'Biệt danh'} onClose={() => setDialog(null)} initialFocus={nameInput}>
      <form className="chat-group-form" onSubmit={saveName}>
        <input ref={nameInput} aria-label={isGroup ? 'Tên nhóm' : 'Biệt danh'} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} placeholder={active.name} />
        <div className="chat-dialog-actions">
          <button type="button" onClick={() => setDialog(null)}>Hủy</button>
          <button type="submit" className="chat-action-primary" disabled={isGroup && !name.trim()}>Lưu</button>
        </div>
      </form>
    </ChatDialog>}
    {dialog === 'clear' && <ChatDialog title="Xóa lịch sử trò chuyện" onClose={() => setDialog(null)} initialFocus={clearCancel} describedBy="chat-clear-description">
      <p id="chat-clear-description">Bạn sẽ không còn thấy tin nhắn và tệp đã chia sẻ trong cuộc trò chuyện này.</p>
      <div className="chat-dialog-actions">
        <button ref={clearCancel} type="button" className="chat-dialog-cancel" onClick={() => setDialog(null)}>Hủy</button>
        <button type="button" className="chat-action-danger" onClick={() => { onClearHistory(); setDialog(null); }}>Xóa</button>
      </div>
    </ChatDialog>}
  </aside>;
}
