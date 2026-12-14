import { useSettingsLanguage } from '../settingsLanguage.js';
import { useState } from 'react';
import SettingsPasswordField from './SettingsPasswordField.jsx';
import { api } from '../../../lib/api.js';
import { isValidNewPassword } from '../../../lib/authValidation.js';

const emptyValues = { currentPassword: '', newPassword: '', confirmPassword: '' };

export default function ChangePasswordForm({ demo, onCancel, onSuccess }) {
  const { t } = useSettingsLanguage();
  const [values, setValues] = useState(emptyValues);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const passwordValid = isValidNewPassword(values.newPassword);
  const passwordsMatch = values.confirmPassword === values.newPassword;
  const canSubmit = Boolean(values.currentPassword && passwordValid && passwordsMatch && !busy && !demo);
  function update(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
    setNotice('');
    setFailure('');
  }
  async function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setNotice('');
    setFailure('');
    try {
      await api('/users/me/password', { method: 'PATCH', body: values });
      setValues(emptyValues);
      setNotice(t("Đã đổi mật khẩu. Các phiên đăng nhập khác đã kết thúc."));
      onSuccess?.();
    } catch (error) {
      setFailure(error.status === 404 || error instanceof TypeError ? t("Chưa thể kết nối chức năng đổi mật khẩu.") : error.message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <p className="settings-option-description">{t("Sau khi đổi mật khẩu thành công, các phiên đăng nhập khác sẽ kết thúc. Phiên hiện tại được giữ lại.")}</p>
    <form className="settings-password-form" onSubmit={submit}>
      <div className="settings-fields">
        <SettingsPasswordField label={t("Mật khẩu hiện tại")} name="currentPassword" value={values.currentPassword} onChange={(value) => update('currentPassword', value)} autoComplete="current-password" />
        <SettingsPasswordField label={t("Mật khẩu mới")} name="newPassword" value={values.newPassword} onChange={(value) => update('newPassword', value)} autoComplete="new-password" newPassword hint={t("8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.")} />
        <SettingsPasswordField label={t("Nhập lại mật khẩu mới")} name="confirmPassword" value={values.confirmPassword} onChange={(value) => update('confirmPassword', value)} autoComplete="new-password"
          error={values.confirmPassword && !passwordsMatch ? t("Mật khẩu nhập lại chưa khớp.") : undefined} />
      </div>
      {notice && <p className="settings-inline-notice" role="status">{notice}</p>}
      {failure && <p className="settings-error" role="alert">{failure}</p>}
      <div className="settings-security-actions">
        <button type="button" className="settings-button settings-button-secondary" disabled={busy} onClick={onCancel}>{t("Hủy")}</button>
        <button type="submit" className="settings-button settings-button-primary" disabled={!canSubmit}>{busy ? t("Đang đổi…") : t("Đổi mật khẩu")}</button>
      </div>
    </form>
  </>;
}
