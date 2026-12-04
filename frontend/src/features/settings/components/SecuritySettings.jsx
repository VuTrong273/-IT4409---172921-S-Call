import { useLayoutEffect, useRef, useState } from 'react';
import { useSettingsLanguage } from '../settingsLanguage.js';
import ActionIcon from '../../conversations/components/ConversationActionIcon.jsx';
import ChangePasswordForm from './ChangePasswordForm.jsx';
import DeactivateAccount from './DeactivateAccount.jsx';

export default function SecuritySettings({ role, demo }) {
  const { t } = useSettingsLanguage();
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState(false);
  const opener = useRef(null);
  const back = useRef(null);
  const passwordForm = form === 'password';
  const canDeactivate = role !== 'admin' && role !== 'super_admin';

  useLayoutEffect(() => {
    const target = open ? back.current : opener.current;
    target?.focus({ preventScroll: true });
  }, [open]);

  function showForm(event, name) {
    opener.current = event.currentTarget;
    setForm(name);
    setOpen(true);
  }

  function closeForm() { setOpen(false); }

  return <div className="settings-slider" data-detail-open={open}>
    <div className="settings-slide-track">
      <div className="settings-slide-pane" inert={open}>
        <div className="settings-scroll">
          <div className="settings-content settings-sections">
            <section className="settings-option-group" aria-labelledby="security-password-group">
              <h2 id="security-password-group">{t("Mật khẩu")}</h2>
              <button type="button" className="settings-option-link" onClick={(event) => showForm(event, 'password')}>
                {t("Đổi mật khẩu")}<ActionIcon name="chevron" />
              </button>
            </section>
            {canDeactivate && <section className="settings-option-group" aria-labelledby="security-account-group">
              <h2 id="security-account-group">{t("Quản lý tài khoản")}</h2>
              <button type="button" className="settings-option-link settings-option-danger" onClick={(event) => showForm(event, 'deactivate')}>
                {t("Vô hiệu hóa tài khoản")}<ActionIcon name="chevron" />
              </button>
            </section>}
          </div>
        </div>
      </div>
      <section className="settings-slide-pane" aria-labelledby={form ? 'security-form-heading' : undefined} inert={!open}>
        {form && <div className="settings-scroll">
          <div className="settings-content">
            <header className="settings-subpage-header">
              <button ref={back} type="button" className="chat-icon-button" aria-label={t("Quay lại tài khoản và bảo mật")} onClick={closeForm}>
                <ActionIcon name="chevron" />
              </button>
              <h3 id="security-form-heading">{t(passwordForm ? "Đổi mật khẩu" : "Vô hiệu hóa tài khoản")}</h3>
            </header>
            <div className="settings-editor">
              {passwordForm ? <ChangePasswordForm key={String(open)} demo={demo} onCancel={closeForm} /> :
                canDeactivate && <DeactivateAccount key={String(open)} demo={demo} onCancel={closeForm} />}
            </div>
          </div>
        </div>}
      </section>
    </div>
  </div>;
}
