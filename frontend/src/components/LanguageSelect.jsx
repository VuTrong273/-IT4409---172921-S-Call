import MenuSelect from './MenuSelect.jsx';

const languages = [
  { value: 'vi', label: 'Tiếng Việt', lang: 'vi' },
  { value: 'en', label: 'English', lang: 'en' },
];

export default function LanguageSelect({ value, onChange, label, showLabel = false }) {
  return <MenuSelect label={label} triggerText={showLabel ? label : undefined} value={value} onChange={onChange} options={languages} />;
}
