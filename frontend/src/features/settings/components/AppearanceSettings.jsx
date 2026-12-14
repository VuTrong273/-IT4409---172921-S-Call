import { useSettingsLanguage } from '../settingsLanguage.js';
import MenuSelect from '../../../components/MenuSelect.jsx';
import SettingsSection from './SettingsSection.jsx';

const themes = [{ id: 'light', label: 'Sáng' }, { id: 'dark', label: 'Tối' }, { id: 'system', label: 'Theo thiết bị' }];
const fontSizes = [{ value: 'small', label: 'Nhỏ' }, { value: 'medium', label: 'Vừa' }, { value: 'large', label: 'Lớn' }];

export function ThemeSettings({ theme, onThemeChange }) {
  const { t } = useSettingsLanguage();
  return <SettingsSection id="theme-label" title={t("Chế độ hiển thị")}>
    <fieldset className="settings-theme-fieldset" aria-labelledby="theme-label">
      <div className="settings-theme-options">{themes.map((item) => <label key={item.id} className={`settings-theme-option ${theme === item.id ? 'is-selected' : ''}`}>
        <input type="radio" name="theme" value={item.id} checked={theme === item.id} onChange={() => onThemeChange(item.id)} />
        <span className={`settings-theme-preview theme-preview-${item.id}`} aria-hidden="true"><i /><span><b /><b /><b /></span></span>
        <span className="settings-theme-label">{t(item.label)}<span aria-hidden="true">{theme === item.id ? '✓' : ''}</span></span>
      </label>)}</div>
    </fieldset>
  </SettingsSection>;
}

export default function AppearanceSettings({ theme, onThemeChange, preferences, onPreferenceChange }) {
  const { t } = useSettingsLanguage();
  return <div className="settings-sections">
    <ThemeSettings theme={theme} onThemeChange={onThemeChange} />
    <SettingsSection id="chat-font-label" title={t("Cỡ chữ tin nhắn")}>
      <div className="settings-preference-row settings-row-first settings-font-row">
        <MenuSelect label={t("Cỡ chữ tin nhắn")} value={preferences.fontSize}
          options={fontSizes.map((size) => ({ ...size, label: t(size.label) }))}
          onChange={(value) => onPreferenceChange('fontSize', value)} />
      </div>
      <div className="settings-font-preview" role="group" aria-label={t("Xem trước cỡ chữ")}>
        <p>{t("Xin chào! Hôm nay bạn thế nào?")}</p>
        <p>{t("Mình khỏe, cảm ơn bạn!")}</p>
      </div>
    </SettingsSection>
  </div>;
}
