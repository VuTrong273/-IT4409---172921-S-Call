import { useSettingsLanguage } from '../settingsLanguage.js';
import LanguageSelect from '../../../components/LanguageSelect.jsx';
import SettingsSection from './SettingsSection.jsx';

export default function GeneralSettings() {
  const { language, setLanguage, t } = useSettingsLanguage();
  return <SettingsSection id="general-language-heading" title={t("Ngôn ngữ")} cardClassName="settings-language-card">
      <div className="settings-preference-row settings-row-first">
        <h3>{t("Ngôn ngữ hiển thị")}</h3>
        <LanguageSelect label={t("Ngôn ngữ")} value={language} onChange={setLanguage} />
      </div>
  </SettingsSection>;
}
