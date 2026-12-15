import { useSettingsLanguage } from '../settingsLanguage.js';
import { useState } from 'react';
import LanguageSelect from '../../../components/LanguageSelect.jsx';
import SettingsSection from './SettingsSection.jsx';

export default function GeneralSettings() {
  const { language, setLanguage, t } = useSettingsLanguage();
  const [permission, setPermission] = useState(() => window.Notification?.permission);
  const [requesting, setRequesting] = useState(false);
  const [failed, setFailed] = useState(false);

  async function enableNotifications() {
    setRequesting(true);
    setFailed(false);
    try { setPermission(await window.Notification.requestPermission()); }
    catch { setFailed(true); }
    finally { setRequesting(false); }
  }

  return <>
    <SettingsSection id="general-language-heading" title={t("Ngôn ngữ")} cardClassName="settings-language-card">
      <div className="settings-preference-row settings-row-first">
        <h3>{t("Ngôn ngữ hiển thị")}</h3>
        <LanguageSelect label={t("Ngôn ngữ")} value={language} onChange={setLanguage} />
      </div>
    </SettingsSection>
    {permission && <SettingsSection id="general-notifications-heading" title={t("Thông báo trên máy tính")}>
      <div className="settings-preference-row settings-row-first">
        <div>
          <h3>{t("Tin nhắn mới khi ở tab khác")}</h3>
          {permission === 'denied' && <p>{t("Hãy cho phép thông báo trong cài đặt của trình duyệt.")}</p>}
          {failed && <p role="alert">{t("Chưa thể bật thông báo. Hãy thử lại.")}</p>}
        </div>
        {permission === 'default' && <button type="button" className="settings-button settings-button-secondary"
          onClick={enableNotifications} disabled={requesting}>{t("Bật thông báo")}</button>}
        {permission === 'granted' && <span role="status">{t("Đã bật")}</span>}
      </div>
    </SettingsSection>}
  </>;
}
