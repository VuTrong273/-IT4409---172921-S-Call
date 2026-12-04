import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useLoginLanguage } from './loginLanguage.js';
import AuthFooter from './components/AuthFooter.jsx';
import PasswordField from './components/PasswordField.jsx';
import { requestRegistrationCode, verifyRegistrationCode, discardRegistrationCode, RESEND_SECONDS } from './registrationService.js';
import { api } from '../../lib/api.js';
import { isValidAccountIdentifier, isValidNewPassword } from '../../lib/authValidation.js';
import './AuthPage.css';
import './RegisterPage.css';

export default function ForgotPasswordPage() {
  const { language, setLanguage, t } = useLoginLanguage(true);
  const text = (vi, en) => language === 'en' ? en : vi;
  const [stage, setStage] = useState('request');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [emailValid, setEmailValid] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const challengeRef = useRef(null);
  const pending = useRef(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => () => discardRegistrationCode(challengeRef.current), []);
  useEffect(() => {
    if (stage !== 'verify') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stage]);
  useEffect(() => {
    const before = document.title;
    document.title = text('Khôi phục mật khẩu | S-Call', 'Password recovery | S-Call');
    return () => { document.title = before; };
  }, [language]);
  const remaining = challenge ? Math.max(0, Math.ceil((challenge.expiresAt - now) / 1000)) : 0;
  const resendIn = challenge ? Math.max(0, Math.ceil((challenge.resendAt - now) / 1000)) : 0;
  const needsEmail = challenge && !challenge.demo && !identifier.includes('@');
  const identifierValid = isValidAccountIdentifier(identifier);
  const identifierError = Boolean(identifier.trim() && !identifierValid);
  const passwordValid = isValidNewPassword(password);
  const passwordMatches = password === confirm;
  const canReset = passwordValid && passwordMatches && (!needsEmail || emailValid);
  async function run(action) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try { await action(); } catch (failure) {
      setError(failure.status === 404 || failure instanceof TypeError
        ? text('Chưa thể kết nối chức năng khôi phục mật khẩu.', 'Password recovery is unavailable.')
        : t(failure.message));
    }
    finally { pending.current = false; setBusy(false); }
  }
  async function requestCode() {
    const recipient = identifier.trim();
    let next;
    try {
      const result = await api('/auth/forgot-password', { method: 'POST', body: { identifier: recipient } });
      if (typeof result?.message !== 'string') throw new Error('Phản hồi gửi mã không hợp lệ.');
      const sentAt = Date.now();
      next = { id: sentAt, expiresAt: sentAt + 600_000, resendAt: sentAt + RESEND_SECONDS * 1000 };
    } catch (failure) {
      if (!import.meta.env.DEV || !(failure.status === 404 || failure.status >= 500 || failure instanceof TypeError)) throw failure;
      next = { ...await requestRegistrationCode({ email: recipient, ttlSeconds: 600 }), demo: true };
    }
    discardRegistrationCode(challengeRef.current);
    challengeRef.current = next.demo ? next.id : null;
    setEmail(recipient.includes('@') ? recipient : '');
    setEmailValid(false);
    setChallenge(next); setCode(''); setNow(Date.now()); setStage('verify');
  }
  function request(event) {
    event.preventDefault();
    if (!identifierValid) return;
    return run(requestCode);
  }
  function verify(event) {
    event.preventDefault();
    if (Date.now() >= challenge.expiresAt || !/^\d{6}$/.test(code)) return;
    return run(async () => {
      if (challenge.demo) await verifyRegistrationCode(challenge.id, code);
      setStage('reset');
    });
  }
  function reset(event) {
    event.preventDefault(); setError('');
    if (!passwordValid) { setError(t('Mật khẩu cần 8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.')); return; }
    if (!passwordMatches) { setError(text('Mật khẩu nhập lại chưa khớp.', 'The passwords do not match.')); return; }
    if (needsEmail && !emailValid) return;
    return run(async () => {
      if (!challenge.demo) {
        if (Date.now() >= challenge.expiresAt) {
          setNow(Date.now()); setStage('verify');
          throw new Error(text('Mã đã hết hạn. Hãy gửi lại mã.', 'Code expired. Request a new code.'));
        }
        try {
          await api('/auth/reset-password', { method: 'POST', body: { email: email.trim(), otp: code, newPassword: password, confirmPassword: confirm } });
        } catch (failure) {
          if (failure.code === 'INVALID_OTP') { setNow(Date.now()); setStage('verify'); }
          throw failure;
        }
      }
      setCode(''); setPassword(''); setConfirm(''); setStage('success');
    });
  }
  function restart() {
    discardRegistrationCode(challengeRef.current); challengeRef.current = null;
    setStage('request'); setChallenge(null); setCode(''); setError('');
  }
  const titles = {
    request: text('Quên mật khẩu?', 'Forgot your password?'),
    verify: text('Nhập mã xác minh', 'Enter verification code'),
    reset: text('Đặt mật khẩu mới', 'Set a new password'),
    success: challenge?.demo ? text('Hoàn tất bản demo', 'Demo complete') : text('Đã đổi mật khẩu', 'Password changed'),
  };
  return <div className="auth-page"><main className="register-main"><section className="register-content" aria-labelledby="recovery-title">
    <Link to="/login" className="register-back-link" aria-label={t('Quay lại đăng nhập')}>←</Link>
    <Link to="/" className="register-logo"><img src="/favicon.svg" alt="" />S-Call</Link>
    <h1 id="recovery-title" className="register-title">{titles[stage]}</h1>
    <p className="register-description">{stage === 'request' ? text('Nhập email hoặc tên đăng nhập để nhận mã khôi phục.', 'Enter your email or username to request a recovery code.') : stage === 'verify' ? text('Nếu tài khoản tồn tại, mã sẽ được gửi đến email đã đăng ký.', 'If the account exists, a code will be sent to its registered email.') : stage === 'reset' ? text('Chọn mật khẩu mới và nhập lại để xác nhận.', 'Choose a new password and confirm it.') : null}</p>
    {challenge?.demo && <div className="registration-demo" role="note">{text('Chế độ demo: không gửi email hoặc thay đổi mật khẩu thật.', 'Demo mode: no email is sent and no actual password is changed.')}</div>}
    <div className="register-form-body">
      {stage === 'request' && <form className="register-form" onSubmit={request}>
        <div className="auth-field">
          <label className="auth-label" htmlFor="recovery-identifier">{t('Email hoặc tên đăng nhập')}</label>
          <input id="recovery-identifier" className="auth-input" value={identifier} onChange={(event) => { setIdentifier(event.target.value); setError(''); }}
            aria-invalid={identifierError} aria-describedby={identifierError ? 'recovery-identifier-error' : undefined}
            autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} />
          {identifierError && <p id="recovery-identifier-error" className="auth-field-error">{t('Nhập email hoặc tên đăng nhập hợp lệ.')}</p>}
        </div>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button type="submit" disabled={busy || !identifierValid} className="auth-button auth-button-primary">{busy ? t('Đang xử lý...') : text('Gửi mã xác minh', 'Send verification code')}</button>
      </form>}
      {stage === 'verify' && <><form className="register-form" onSubmit={verify}>{challenge.demo && <div className="registration-demo-code">{text('Mã OTP demo:', 'Demo OTP:')}<strong>{challenge.demoCode}</strong><span>{identifier}</span></div>}<div><label htmlFor="recovery-code" className="auth-label">{text('Mã xác minh', 'Verification code')}</label><input key={challenge.id} id="recovery-code" className="auth-input registration-otp" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoFocus aria-describedby="recovery-expiry" /><p id="recovery-expiry" className="auth-field-hint">{remaining ? text('Mã hết hạn sau ', 'Code expires in ') + `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}` : text('Mã đã hết hạn. Hãy gửi lại mã.', 'Code expired. Request a new code.')}</p></div>{error && <div className="auth-error" role="alert">{error}</div>}<button type="submit" disabled={busy || !remaining || code.length !== 6} className="auth-button auth-button-primary">{challenge.demo ? text('Xác minh', 'Verify') : text('Tiếp tục', 'Continue')}</button></form><div className="registration-otp-actions"><button type="button" disabled={busy || resendIn > 0} onClick={() => { if (Date.now() >= challenge.resendAt) run(requestCode); }}>{resendIn ? text('Gửi lại sau ', 'Resend in ') + `${resendIn}s` : text('Gửi lại mã', 'Resend code')}</button><button type="button" onClick={restart} disabled={busy}>{text('Đổi email / tên đăng nhập', 'Change email / username')}</button></div></>}
      {stage === 'reset' && <form className="register-form" onSubmit={reset}>
        {needsEmail && <div>
          <label htmlFor="reset-email" className="auth-label">{text('Email đã đăng ký', 'Registered email')}</label>
          <input id="reset-email" className="auth-input" type="email" value={email} onChange={(event) => {
            setEmail(event.target.value);
            setEmailValid(event.target.validity.valid);
          }} autoComplete="email" required />
        </div>}
        <PasswordField showLabel t={t} label={text('Mật khẩu mới', 'New password')} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
        <p className="auth-field-hint">{t('8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.')}</p>
        <PasswordField showLabel t={t} label={text('Nhập lại mật khẩu', 'Confirm password')} value={confirm} onChange={(event) => setConfirm(event.target.value)}
          error={confirm && !passwordMatches ? text('Mật khẩu nhập lại chưa khớp.', 'The passwords do not match.') : undefined} autoComplete="new-password" />
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button type="submit" className="auth-button auth-button-primary" disabled={busy || !canReset}>{busy ? t('Đang xử lý...') : text('Lưu mật khẩu mới', 'Save new password')}</button>
      </form>}
      {stage === 'success' && <Link to="/login" className="auth-button auth-button-primary">{text('Về trang đăng nhập', 'Back to login')}</Link>}
    </div>
  </section></main><AuthFooter language={language} setLanguage={setLanguage} t={t} /></div>;
}
