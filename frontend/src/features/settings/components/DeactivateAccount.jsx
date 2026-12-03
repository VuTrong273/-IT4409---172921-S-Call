import { useState } from 'react';
import SettingsPasswordField from './SettingsPasswordField.jsx';
import { api, setAccessToken } from '../../../lib/api.js';
import { getSession, saveSession } from '../../../lib/session.js';

export default function DeactivateAccount({ role }) {
  const [expanded, setExpanded] = useState(false);
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  if (role === 'admin' || role === 'super_admin') return null;
  function cancel() { setExpanded(false); setPassword(''); setNotice(''); }
  async function submit(event) {
    event.preventDefault();
    if (!password || busy) return;
    const userId = getSession()?.user.id;
    setBusy(true);
    setNotice('');
    try {
      await api('/users/me/deactivate', { method: 'POST', body: { password } });
      if (getSession()?.user.id === userId) { setAccessToken(null); saveSession(null); }
    } catch (error) {
      setNotice(error.status === 404 || error instanceof TypeError ? 'Chưa thể kết nối chức năng vô hiệu hóa tài khoản.' : error.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="settings-editor settings-deactivate" aria-labelledby="settings-deactivate-heading">
    <header><h2 id="settings-deactivate-heading">Vô hiệu hóa tài khoản</h2><p>Bạn sẽ được đăng xuất khỏi mọi thiết bị và hiển thị ngoại tuyến. Đăng nhập lại để kích hoạt lại tài khoản.</p></header>
    {!expanded ? <button type="button" className="settings-button settings-button-danger" aria-expanded={false} onClick={() => setExpanded(true)}>Vô hiệu hóa tài khoản</button> : <form onSubmit={submit}>
      <div className="settings-fields"><SettingsPasswordField label="Xác nhận mật khẩu" name="password" value={password} onChange={(value) => { setPassword(value); setNotice(''); }} autoComplete="current-password" hint="Nhập mật khẩu hiện tại để xác nhận yêu cầu vô hiệu hóa." /></div>
      {notice && <p className="settings-error" role="alert">{notice}</p>}
      <div className="settings-security-actions"><button type="button" className="settings-button settings-button-secondary" disabled={busy} onClick={cancel}>Hủy</button><button type="submit" className="settings-button settings-button-danger" disabled={busy}>{busy ? 'Đang xử lý…' : 'Xác nhận vô hiệu hóa'}</button></div>
    </form>}
  </section>;
}
