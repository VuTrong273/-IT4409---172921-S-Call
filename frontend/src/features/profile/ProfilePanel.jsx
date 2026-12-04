import ContactProfileDialog from '../conversations/components/ContactProfileDialog.jsx';
import '../settings/components/SettingsControls.css';
import './ProfilePanel.css';

export default function ProfilePanel({ profile, onSave, onClose, feedback }) {
  return <ContactProfileDialog contact={profile} onSaveProfile={onSave} onClose={onClose} feedback={feedback} />;
}
