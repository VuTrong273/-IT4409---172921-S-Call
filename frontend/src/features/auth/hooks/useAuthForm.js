import { roleHome } from '../../../app/workspaceRoutes.js';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../../lib/api.js';
import { isValidAccountIdentifier, isValidNewPassword, isValidUsername } from '../../../lib/authValidation.js';
import { useAuth } from '../../../app/providers/AuthProvider.jsx';
import { demoLogin } from '../demoAccount.js';

function apiErrorMessage(error) {
  if (error.code === 'INVALID_CREDENTIALS') return 'Email/username hoặc mật khẩu chưa chính xác.';
  if (error.code === 'ACCOUNT_BANNED') return 'Tài khoản hiện đã bị khóa. Vui lòng liên hệ quản trị viên.';
  if (error.code === 'EMAIL_TAKEN') return 'Email này đã được sử dụng.';
  if (error.code === 'USERNAME_TAKEN') return 'Tên đăng nhập này đã được sử dụng.';
  if (error.status === 400) return error.message || 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.';
  if (error instanceof TypeError || error.status === 404 || error.status >= 500) return 'Không thể kết nối máy chủ. Hãy kiểm tra backend rồi thử lại.';
  return error.message || 'Đã có lỗi xảy ra. Vui lòng thử lại.';
}

export default function useAuthForm(mode) {
  const isRegister = mode === 'register';
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const [values, setValues] = useState({ email: '', username: '', displayName: '', identifier: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [passwordError, setPasswordError] = useState('');
  const identifierValid = isValidAccountIdentifier(values.identifier);
  const canSignIn = identifierValid && Boolean(values.password);
  const email = values.email.trim();
  const displayName = values.displayName.trim();
  const username = values.username.trim();
  const canRegister = Boolean(displayName && email.includes('@') && isValidAccountIdentifier(email)
    && isValidUsername(username) && isValidNewPassword(values.password));
  const update = (key) => (event) => {
    const { value } = event.target;
    setValues((current) => ({ ...current, [key]: value }));
    if (isRegister) {
      setError('');
      setPasswordError('');
    }
  };

  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    setError('');
    setPasswordError('');
    if (isRegister && !isValidNewPassword(values.password)) {
      setPasswordError('Mật khẩu cần 8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.');
      return;
    }
    if (isRegister && !isValidUsername(username)) {
      setError('Tên đăng nhập cần 3–30 ký tự: chữ cái, số, dấu chấm hoặc gạch dưới.');
      return;
    }
    if (isRegister ? !canRegister : !canSignIn) return;
    pending.current = true;
    setBusy(true);
    try {
      const body = isRegister
        ? { email, username, displayName, password: values.password }
        : { identifier: values.identifier.trim(), password: values.password };
      const result = (!isRegister && demoLogin(body.identifier, body.password)) || await api(isRegister ? '/auth/register' : '/auth/login', { method: 'POST', body });
      signIn(result);
      navigate(roleHome(result.user.role));
    } catch (requestError) {
      setError(apiErrorMessage(requestError));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return { values, update, submit, busy, error, setError, passwordError, canSignIn, canRegister, identifierValid };
}
