import { useSettingsLanguage } from './settingsLanguage.js';
import { Link, useSearchParams } from 'react-router';
import { WORKSPACE_PATHS } from '../../app/workspaceRoutes.js';
import AppearanceSettings from './components/AppearanceSettings.jsx';
import { isDemoSession } from '../auth/demoAccount.js';
import { getSession } from '../../lib/session.js';
import PrivacySettings from './components/PrivacySettings.jsx';
import SettingsIcon from './components/SettingsIcon.jsx';
import ActionIcon from '../conversations/components/ConversationActionIcon.jsx';
import SecuritySettings from './components/SecuritySettings.jsx';
import GeneralSettings from './components/GeneralSettings.jsx';
import CallSettings from './components/CallSettings.jsx';
import './components/SettingsControls.css';
import './SettingsWorkspace.css';

const sections = [
  { id: 'general', label: 'Cài đặt chung', icon: 'general' },
  { id: 'security', label: 'Tài khoản và bảo mật', icon: 'security' },
  { id: 'privacy', label: 'Quyền riêng tư', icon: 'privacy' },
  { id: 'appearance', label: 'Giao diện', icon: 'appearance' },
  { id: 'calls', label: 'Cài đặt cuộc gọi', icon: 'calls' },
];

export default function SettingsWorkspace({ profile, mobileAccount, theme, onThemeChange, preferences, onPreferenceChange, blockedUsers, onUnblock }) {
  const { language, t } = useSettingsLanguage();
  const [params] = useSearchParams();
  const demo = isDemoSession(getSession());
  const selectedSection = sections.find((item) => item.id === params.get('section'));
  const current = selectedSection ?? sections[0];
  return <section className="settings-workspace compact-directory" data-section-open={Boolean(selectedSection)} lang={language} aria-label={t("Cài đặt ứng dụng")}>
    <aside className="settings-navigation compact-index">
      <header><h1>{t("Cài đặt")}</h1>{mobileAccount}</header>
      <nav aria-label={t("Các mục cài đặt")}>{sections.map((item) => <Link key={item.id}
        to={WORKSPACE_PATHS.settings + '?section=' + item.id} aria-current={current.id === item.id ? 'page' : undefined}
        className={'settings-nav-item ' + (current.id === item.id ? 'is-selected' : '')}>
        <SettingsIcon name={item.icon} /><span>{t(item.label)}</span>
      </Link>)}</nav>
    </aside>
    <main className="settings-main compact-content" aria-labelledby="settings-title">
      <header className="settings-header">
        <Link to={WORKSPACE_PATHS.settings} replace className="workspace-back chat-icon-button" aria-label={t("Quay lại các mục cài đặt")}><ActionIcon name="chevron" /></Link>
        <h2 id="settings-title">{t(current.label)}</h2>
      </header>
      {current.id === 'privacy' ? <PrivacySettings blockedUsers={blockedUsers} onUnblock={onUnblock} /> :
      current.id === 'security' ? <SecuritySettings role={profile.role} demo={demo} /> :
        <div className="settings-scroll" key={current.id}><div className="settings-content">
          {current.id === 'general' && <GeneralSettings />}
          {current.id === 'appearance' && <AppearanceSettings theme={theme} onThemeChange={onThemeChange} preferences={preferences} onPreferenceChange={onPreferenceChange} />}
          {current.id === 'calls' && <CallSettings />}
        </div></div>
      }
    </main>
  </section>;
}
