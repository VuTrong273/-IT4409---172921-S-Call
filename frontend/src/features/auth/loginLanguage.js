import { useEffect } from 'react';
import { useLanguage } from '../../app/useLanguage.js';

const english = {
  'Vui lòng nhập họ và tên.': 'Please enter your full name.',
  'Mã đã hết hạn. Vui lòng gửi lại mã mới.': 'This code has expired. Request a new code.',
  'Bạn đã nhập sai 5 lần. Vui lòng gửi lại mã mới.': 'You have entered an incorrect code five times. Request a new code.',
  'Mã xác minh chưa chính xác. Vui lòng thử lại.': 'The verification code is incorrect. Please try again.',
  "Quay lại đăng nhập": "Back to login",
  "Tôi có tài khoản rồi": "I already have an account",
  "Tạo tài khoản để trò chuyện và giữ liên lạc với những người bạn quan tâm.": "Create an account to chat and stay in touch with the people you care about.",
  "Nhanh chóng và dễ dàng.": "Quick and easy.",
  "Đã có tài khoản?": "Already have an account?",
  "Họ và tên": "Full name",
  "Ngày sinh (không bắt buộc)": "Date of birth (optional)",
  "Ngày sinh phải từ 01/01/1900 đến hôm nay.": "Enter a birth date between January 1, 1900 and today.",
  "Số điện thoại (không bắt buộc)": "Phone number (optional)",
  "Số điện thoại": "Phone number",
  "Số điện thoại cần 8–15 chữ số, có thể bắt đầu bằng +.": "Use 8–15 digits, optionally starting with +.",
  "Tên đăng nhập": "Username",
  "Tạo tài khoản": "Create account",
  "3–30 ký tự, gồm chữ cái, số, dấu chấm hoặc gạch dưới.": "3\u201330 characters: letters, numbers, dots, or underscores.",
  "8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.": "8\u201372 characters, including at least one letter and one number.",
  "Mật khẩu cần 8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.": "Use 8\u201372 characters, including at least one letter and one number.",
  "Tên đăng nhập cần 3–30 ký tự: chữ cái, số, dấu chấm hoặc gạch dưới.": "Your username must be 3\u201330 characters: letters, numbers, dots, or underscores.",
  "Email này đã được sử dụng.": "This email is already in use.",
  "Tên đăng nhập này đã được sử dụng.": "This username is already in use.",
  "S-Call — Trang chủ": "S-Call — Home",
  "Trang chủ": "Home",
  "Nơi dành cho những cuộc trò chuyện": "A place for",
  "có ý nghĩa.": "meaningful conversations.",
  "Đăng nhập vào S-Call": "Log in to S-Call",
  "Email hoặc tên đăng nhập": "Email or username",
  "Nhập email hoặc tên đăng nhập hợp lệ.": "Enter a valid email address or username.",
  "Mật khẩu": "Password",
  "Nhập lại mật khẩu": "Confirm password",
  "Mật khẩu nhập lại chưa khớp.": "The passwords do not match.",
  "Hiện mật khẩu": "Show password",
  "Ẩn mật khẩu": "Hide password",
  "Đang xử lý...": "Please wait...",
  "Đăng nhập": "Log in",
  "Quên mật khẩu?": "Forgot password?",
  "Tạo tài khoản mới": "Create new account",
  "Ngôn ngữ": "Language",
  "Email/username hoặc mật khẩu chưa chính xác.": "Your email/username or password is incorrect.",
  "Tài khoản hiện đã bị khóa. Vui lòng liên hệ quản trị viên.": "Your account has been suspended. Please contact an administrator.",
  "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.": "Invalid details. Please check and try again.",
  "Không thể kết nối máy chủ. Hãy kiểm tra backend rồi thử lại.": "Unable to connect. Please try again later.",
  "Đã có lỗi xảy ra. Vui lòng thử lại.": "Something went wrong. Please try again.",
  "Chức năng khôi phục mật khẩu chưa khả dụng. Vui lòng thử lại sau.": "Password recovery is currently unavailable. Please try again later."
};

export function useLoginLanguage(enabled, registering = false) {
  const { language, setLanguage } = useLanguage();
  useEffect(() => {
    if (!enabled) return;
    const previousLanguage = document.documentElement.lang;
    const previousTitle = document.title;
    document.documentElement.lang = language;
    document.title = registering
      ? (language === 'en' ? 'Create account | S-Call' : 'Đăng ký | S-Call')
      : (language === 'en' ? 'Log in | S-Call' : 'Đăng nhập | S-Call');
    return () => {
      document.documentElement.lang = previousLanguage;
      document.title = previousTitle;
    };
  }, [enabled, language, registering]);
  const t = (text) => enabled && language === 'en' ? (english[text] ?? text) : text;
  return { language, setLanguage, t };
}
