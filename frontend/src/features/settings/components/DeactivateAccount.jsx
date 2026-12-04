import { useSettingsLanguage } from '../settingsLanguage.js';
import { useState } from 'react';
import SettingsPasswordField from './SettingsPasswordField.jsx';
import { api, setAccessToken } from '../../../lib/api.js';
import { getSession, saveSession } from '../../../lib/session.js';

export default function DeactivateAccount({ demo, onCancel }) {
  const { t } = useSettingsLanguage();
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    if (!password || busy || demo) return;
    const userId = getSession()?.user.id;
    setBusy(true);
    setNotice('');
    try {
      await api('/users/me/deactivate', { method: 'POST', body: { password } });
      if (getSession()?.user.id === userId) { setAccessToken(null); saveSession(null); }
    } catch (error) {
      setNotice(error.status === 404 || error instanceof TypeError ? t("Chưa thể kết nối chức năng vô hiệu hóa tài khoản.") : error.message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <p className="settings-option-description">{t("Bạn sẽ được đăng xuất khỏi mọi thiết bị và hiển thị ngoại tuyến. Đăng nhập lại để kích hoạt lại tài khoản.")}</p>
    <form className="settings-password-form" onSubmit={submit}>
      <div className="settings-fields"><SettingsPasswordField label={t("Xác nhận mật khẩu")} name="password" value={password} onChange={(value) => { setPassword(value); setNotice(''); }} autoComplete="current-password" hint={t("Nhập mật khẩu hiện tại để xác nhận yêu cầu vô hiệu hóa.")} /></div>
      {notice && <p className="settings-error" role="alert">{notice}</p>}
      <div className="settings-security-actions">
        <button type="button" className="settings-button settings-button-secondary" disabled={busy} onClick={onCancel}>{t("Hủy")}</button>
        <button type="submit" className="settings-button settings-button-danger" disabled={!password || busy || demo}>{busy ? t("Đang xử lý…") : t("Xác nhận vô hiệu hóa")}</button>
      </div>
    </form>
  </>;
}
