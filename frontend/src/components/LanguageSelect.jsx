import MenuSelect from './MenuSelect.jsx';

const languages = [
  { value: 'vi', label: 'Tiếng Việt', lang: 'vi' },
  { value: 'en', label: 'English', lang: 'en' },
];

export default function LanguageSelect({ value, onChange, label }) {
  return <MenuSelect label={label} value={value} onChange={onChange} options={languages} />;
}
