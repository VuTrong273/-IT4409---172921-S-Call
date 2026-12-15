import { Link } from 'react-router';
import useAuthForm from './hooks/useAuthForm.js';
import { useLoginLanguage } from './loginLanguage.js';
import AuthFooter from './components/AuthFooter.jsx';
import PasswordField from './components/PasswordField.jsx';
import { usernamePattern } from '../../lib/authValidation.js';
import './AuthPage.css';
import './RegisterPage.css';

export default function RegisterPage() {
  const { language, setLanguage, t } = useLoginLanguage(true, true);
  const {
    values, update, submit, busy, error, passwordError, confirmPasswordError, canRegister, latestBirthDate, birthDateValid, phoneValid,
  } = useAuthForm('register');

  return <div className="auth-page auth-register">
    <main className="register-main">
      <section aria-labelledby="register-title" className="register-content">
        <Link to="/login" aria-label={t('Quay lại đăng nhập')} className="register-back-link">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
        </Link>
        <Link to="/" aria-label={t('S-Call — Trang chủ')} className="register-logo"><img src="/favicon.svg" alt="" />S-Call</Link>
        <h1 id="register-title" className="register-title">{t('Tạo tài khoản mới')}</h1>
        <p className="register-description">{t('Tạo tài khoản để trò chuyện và giữ liên lạc với những người bạn quan tâm.')}</p>
        <div className="register-form-body">
          <form className="register-form" onSubmit={submit}>
            <div className="auth-field">
              <label htmlFor="register-name" className="auth-label">{t('Họ và tên')}</label>
              <input id="register-name" name="displayName" className="auth-input" value={values.displayName} onChange={update('displayName')} autoComplete="name" maxLength={100} required placeholder={t('Họ và tên')} />
            </div>
            <div className="auth-field">
              <label htmlFor="register-email" className="auth-label">Email</label>
              <input id="register-email" name="email" className="auth-input" type="email" value={values.email} onChange={update('email')} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required placeholder="Email" />
            </div>
            <div className="auth-field">
              <label htmlFor="register-username" className="auth-label">{t('Tên đăng nhập')}</label>
              <input id="register-username" name="username" className="auth-input" value={values.username} onChange={update('username')} autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={30} pattern={usernamePattern} aria-describedby="register-username-hint" required placeholder={t('Tên đăng nhập')} />
              <p id="register-username-hint" className="auth-field-hint">{t('3–30 ký tự, gồm chữ cái, số, dấu chấm hoặc gạch dưới.')}</p>
            </div>
            <div className="auth-field">
              <label htmlFor="register-birth-date" className="auth-label">{t('Ngày sinh (không bắt buộc)')}</label>
              <input id="register-birth-date" name="dateOfBirth" type="date" className="auth-input" value={values.dateOfBirth}
                onChange={update('dateOfBirth')} min="1900-01-01" max={latestBirthDate} autoComplete="bday"
                aria-invalid={!birthDateValid} aria-describedby={birthDateValid ? undefined : 'register-birth-date-error'} />
              {!birthDateValid && <p className="auth-field-error" id="register-birth-date-error">{t('Ngày sinh phải từ 01/01/1900 đến hôm nay.')}</p>}
            </div>
            <div className="auth-field">
              <label htmlFor="register-phone" className="auth-label">{t('Số điện thoại (không bắt buộc)')}</label>
              <input id="register-phone" name="phoneNumber" type="tel" className="auth-input" value={values.phoneNumber}
                onChange={update('phoneNumber')} inputMode="tel" autoComplete="tel" maxLength={20} placeholder={t('Số điện thoại')}
                aria-invalid={!phoneValid} aria-describedby={phoneValid ? undefined : 'register-phone-error'} />
              {!phoneValid && <p className="auth-field-error" id="register-phone-error">{t('Số điện thoại cần 8–15 chữ số, có thể bắt đầu bằng +.')}</p>}
            </div>
            <PasswordField showLabel t={t} label={t('Mật khẩu')} value={values.password} onChange={update('password')} autoComplete="new-password" error={passwordError ? t(passwordError) : undefined} />
            <p className="auth-password-hint">{t('8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.')}</p>
            <PasswordField showLabel t={t} label={t('Nhập lại mật khẩu')} name="confirmPassword"
              value={values.confirmPassword} onChange={update('confirmPassword')} autoComplete="new-password"
              error={confirmPasswordError ? t(confirmPasswordError) : undefined} />
            {error && <div role="alert" className="auth-error">{t(error)}</div>}
            <button type="submit" disabled={busy || !canRegister} className="auth-button auth-button-primary register-submit">{busy ? t('Đang xử lý...') : t('Tạo tài khoản')}</button>
          </form>
          <div className="register-login-link"><Link className="auth-button auth-button-secondary" to="/login">{t('Tôi có tài khoản rồi')}</Link></div>
        </div>
      </section>
    </main>
    <AuthFooter language={language} setLanguage={setLanguage} t={t} />
  </div>;
}
