import { translateWorkspace as t } from '../../conversations/workspaceLanguage.js';
import { useState } from 'react';
import ProfileAvatarEditor from './ProfileAvatarEditor.jsx';

export default function ProfileForm({ profile, avatarOnly = false, onSave, onDone }) {
  const [changes, setChanges] = useState({});
  const [avatarFile, setAvatarFile] = useState();
  const [readingImage, setReadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const draft = { ...profile, ...changes };
  const dirty = Boolean(avatarFile || draft.displayName !== profile.displayName || draft.bio !== profile.bio || draft.avatarUrl !== profile.avatarUrl);
  const busy = saving || readingImage;
  const displayName = draft.displayName.trim();
  const canSubmit = Boolean(!busy && dirty && displayName);
  function update(key, value) { setChanges((current) => ({ ...current, [key]: value })); setError(''); }
  async function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setError('');
    setSaving(true);
    try {
      await onSave({ ...draft, displayName, bio: draft.bio.trim() }, avatarFile);
      onDone();
    } catch (failure) {
      setError(failure.status === 404 || failure instanceof TypeError ? t("Chưa thể kết nối chức năng lưu hồ sơ. Vui lòng thử lại.") : failure.message);
    } finally {
      setSaving(false);
    }
  }
  return <form className="settings-form chat-contact-profile-section profile-edit-form" onSubmit={submit} aria-busy={saving}>
    <div className="profile-form-body chat-panel-scroll">
    {avatarOnly ? <ProfileAvatarEditor profile={draft} disabled={saving} onChange={(value, file) => {
      update('avatarUrl', value);
      setAvatarFile(file);
    }} onBusyChange={setReadingImage} /> :
    <div className="settings-fields">
      <label className="settings-field" htmlFor="profile-name"><span>{t("Tên hiển thị")}</span>
        <input id="profile-name" name="displayName" value={draft.displayName} onChange={(event) => update('displayName', event.target.value)} placeholder={t("Nhập tên của bạn")} maxLength={100} autoComplete="name" required disabled={saving} />
      </label>
      <label className="settings-field" htmlFor="profile-bio"><span>{t("Giới thiệu ")}<small>{t("Không bắt buộc")}</small></span>
        <textarea id="profile-bio" name="bio" value={draft.bio} onChange={(event) => update('bio', event.target.value)} placeholder={t("Viết đôi điều về bạn")} maxLength={255} rows={3} aria-describedby="profile-bio-count" disabled={saving} />
        <small id="profile-bio-count" className="settings-character-count">{draft.bio.length}/255</small>
      </label>
    </div>}
    {error && <p className="settings-error" role="alert">{error}</p>}
    </div>
    <footer className="chat-dialog-actions">
      <button type="button" className="chat-dialog-cancel" disabled={saving} onClick={onDone}>{t("Hủy")}</button>
      <button type="submit" className="chat-action-primary" disabled={!canSubmit}>{saving ? t("Đang lưu…") : t("Cập nhật")}</button>
    </footer>
  </form>;
}
