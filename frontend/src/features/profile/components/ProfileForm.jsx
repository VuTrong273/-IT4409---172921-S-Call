import { translateWorkspace as t } from '../../conversations/workspaceLanguage.js';
import { useState } from 'react';
import ProfileAvatarEditor from './ProfileAvatarEditor.jsx';

const genders = [['male', 'Nam'], ['female', 'Nữ'], ['other', 'Khác']];
const phonePattern = /^\+?[0-9]{8,15}$/;
const normalizePhone = (value) => value.replace(/[\s.()-]/g, '');

export default function ProfileForm({ profile, avatarOnly = false, onSave, onDone }) {
  const [changes, setChanges] = useState({});
  const [avatarFile, setAvatarFile] = useState();
  const [readingImage, setReadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const draft = { ...profile, ...changes };
  const birthday = (profile.dateOfBirth ?? '').slice(0, 10);
  const [date, setDate] = useState(() => birthday ? birthday.split('-').map(Number) : ['', '', '']);
  const [year, month, day] = date;
  const today = new Date();
  const days = year && month ? new Date(year, month, 0).getDate() : 31;
  const complete = date.every(Boolean);
  const dateValid = date.every((value) => !value) || (complete && day <= days && new Date(year, month - 1, day) <= today);
  const dateOfBirth = complete ? date.map((value) => String(value).padStart(2, '0')).join('-') : '';
  const phoneNumber = normalizePhone(draft.phoneNumber ?? '');
  const phoneValid = !phoneNumber || phonePattern.test(phoneNumber);
  const dirty = Boolean(avatarFile || draft.displayName !== profile.displayName || draft.bio !== profile.bio
    || draft.avatarUrl !== profile.avatarUrl || draft.gender !== profile.gender || dateOfBirth !== birthday
    || phoneNumber !== (profile.phoneNumber ?? ''));
  function changeDate(index, value) {
    setDate((previous) => previous.map((part, position) => position === index ? Number(value) || '' : part));
  }
  const busy = saving || readingImage;
  const displayName = draft.displayName.trim();
  const canSubmit = Boolean(!busy && dirty && displayName && (avatarOnly || (dateValid && phoneValid)));
  function update(key, value) { setChanges((current) => ({ ...current, [key]: value })); setError(''); }
  async function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setError('');
    setSaving(true);
    try {
      await onSave({ ...draft, displayName, bio: draft.bio.trim(), dateOfBirth: dateOfBirth || null, phoneNumber: phoneNumber || null }, avatarFile);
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
      <h3>{t("Thông tin cá nhân")}</h3>
      <fieldset className="profile-gender" disabled={saving}><legend>{t("Giới tính")}</legend>
        {genders.map(([value, label]) => <label key={value}><input type="radio" name="gender" value={value} checked={draft.gender === value} onChange={() => update('gender', value)} />{t(label)}</label>)}
      </fieldset>
      <fieldset className="profile-birthday" disabled={saving}><legend>{t("Ngày sinh")}</legend>
        {[[2, "Ngày", 1, days], [1, "Tháng", 1, 12], [0, "Năm", today.getFullYear(), Math.min(1900, year || 1900)]].map(([index, label, start, end]) => <select key={label} aria-label={t(label)} value={date[index]} onChange={(event) => changeDate(index, event.target.value)}>
          {Array.from({ length: Math.abs(end - start) + 1 }, (_, n) => start + (end < start ? -n : n)).map((value) => <option key={value} value={value}>{String(value).padStart(2, '0')}</option>)}
          <option value="">{t(label)}</option>
        </select>)}
      </fieldset>
      {!dateValid && <small>{t("Hãy chọn đủ ngày, tháng, năm sinh hợp lệ.")}</small>}
      <label className="settings-field" htmlFor="profile-phone"><span>{t("Số điện thoại ")}<small>{t("Chỉ bạn nhìn thấy")}</small></span>
        <input id="profile-phone" name="phoneNumber" type="tel" inputMode="tel" value={draft.phoneNumber ?? ''} onChange={(event) => update('phoneNumber', event.target.value)}
          placeholder="0912345678" maxLength={20} autoComplete="tel" disabled={saving} aria-invalid={!phoneValid} aria-describedby={phoneValid ? undefined : 'profile-phone-error'} />
        {!phoneValid && <small id="profile-phone-error">{t("Số điện thoại cần 8–15 chữ số, có thể bắt đầu bằng +.")}</small>}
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
