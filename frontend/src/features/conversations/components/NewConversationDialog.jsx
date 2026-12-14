import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useEffect, useId, useRef, useState } from 'react';
import { groupAvatarError, matchFriend, MIN_GROUP_MEMBERS } from '../chatModel.js';
import { Avatar } from './ChatPrimitives.jsx';
import ChatDialog from './ChatDialog.jsx';
import ActionIcon from './ConversationActionIcon.jsx';

export default function NewConversationDialog({ people, existingMembers = [], initialMemberId, onClose, onCreateGroup, onAddMembers }) {
  const adding = Boolean(onAddMembers);
  const initialFocus = useRef(null);
  const fileRef = useRef(null);
  const errorId = useId();
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => people.some((person) => person.id === initialMemberId) ? [initialMemberId] : []);
  const [avatar, setAvatar] = useState(null);
  const [avatarError, setAvatarError] = useState('');
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const existingIds = new Set(existingMembers.map((person) => person.id));
  const directory = new Map([...existingMembers, ...people].map((person) => [person.id, person]));
  const sortedPeople = [...directory.values()].sort((first, second) => first.name.localeCompare(second.name, workspaceLocale()));
  const members = sortedPeople.filter((person) => !existingIds.has(person.id) && selected.includes(person.id));
  const checkedCount = existingIds.size + members.length;
  const search = query.trim().toLocaleLowerCase();
  const visiblePeople = search ? sortedPeople.filter((person) => matchFriend(person, search)) : sortedPeople;
  const canSubmit = members.length >= (adding ? 1 : MIN_GROUP_MEMBERS);
  const avatarUrl = avatar?.url;

  useEffect(() => () => { if (avatarUrl) URL.revokeObjectURL(avatarUrl); }, [avatarUrl]);

  function chooseAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const error = groupAvatarError(file);
    setAvatarError(error);
    if (!error) setAvatar({ file, url: URL.createObjectURL(file) });
  }

  async function submit(event) {
    event.preventDefault();
    if (!canSubmit || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (adding) await onAddMembers(members);
      else await onCreateGroup(name, members, avatar?.file);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <ChatDialog title={adding ? t("Thêm thành viên") : t("Tạo nhóm trò chuyện")} onClose={onClose} initialFocus={initialFocus}>
    <form className="chat-group-form" onSubmit={submit}>
      {!adding && <div className="chat-group-identity">
        <button type="button" className="chat-group-avatar-picker" onClick={() => fileRef.current?.click()}
          aria-label={avatar ? t("Đổi ảnh nhóm") : t("Chọn ảnh nhóm")} title={avatar ? t("Đổi ảnh nhóm") : t("Chọn ảnh nhóm")}
          aria-describedby={avatarError ? errorId : undefined}>
          {avatarUrl ? <img key={avatarUrl} src={avatarUrl} alt="" onError={() => {
            setAvatar(null);
            setAvatarError(t("Không đọc được ảnh. Vui lòng chọn ảnh khác."));
          }} /> : <ActionIcon name="camera" />}
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={chooseAvatar} />
        <input ref={initialFocus} className="chat-group-name" aria-label={t("Tên nhóm")} placeholder={t("Nhập tên nhóm…")} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} />
      </div>}
      {avatarError && <p id={errorId} className="chat-group-avatar-error chat-compose-error" role="alert">{avatarError}</p>}
      <div className="chat-panel-search-field" role="search">
        <ActionIcon name="search" />
        <input ref={adding ? initialFocus : undefined} type="search" aria-label={t("Tìm bạn bè trong danh sách thành viên")} placeholder={t("Nhập tên bạn bè…")} value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault(); }} />
      </div>
      <fieldset>
        <legend>{t("Thành viên (")}{checkedCount}{t(" đã chọn)")}</legend>
        {visiblePeople.length === 0 && <p role="status">{people.length ? t("Không tìm thấy bạn bè phù hợp.") : t("Chưa có bạn bè để thêm vào nhóm.")}</p>}
        {visiblePeople.map((person) => <label key={person.id} className="chat-member-choice">
          <input type="checkbox" className="chat-circle-control" disabled={existingIds.has(person.id)}
            checked={existingIds.has(person.id) || selected.includes(person.id)} onChange={(event) => {
            const checked = event.target.checked;
            setSelected((current) => checked ? [...current, person.id] : current.filter((id) => id !== person.id));
          }} />
          <Avatar contact={person} />{person.name}
          {existingIds.has(person.id) && <small className="chat-member-status"><ActionIcon name="check" />{t("Đã tham gia")}</small>}
        </label>)}
      </fieldset>
      <div className="chat-dialog-actions">
        <button type="button" className="chat-dialog-cancel" onClick={onClose}>{t("Hủy")}</button>
        <button type="submit" className="chat-action-primary" disabled={busy || !canSubmit}>{adding ? t("Thêm") : t("Tạo nhóm")}</button>
      </div>
    </form>
  </ChatDialog>;
}
