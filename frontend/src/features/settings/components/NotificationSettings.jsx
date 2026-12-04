import { useSettingsLanguage } from '../settingsLanguage.js';
import { useId } from 'react';

function UnavailableToggle({ title, description }) {
  const id = useId();
  return <div className="settings-preference-row"><div><h3 id={id}>{title}</h3><p>{description}</p></div><button type="button" role="switch" aria-checked={false} aria-labelledby={id} disabled className="settings-toggle"><span /></button></div>;
}

export default function NotificationSettings() {
  const { t } = useSettingsLanguage();
  return <section className="settings-editor" aria-labelledby="notifications-heading">
    <header><h2 id="notifications-heading">{t("Thông báo tin nhắn và cuộc gọi")}</h2></header>
    <p className="settings-availability">{t("Các tùy chọn sẽ khả dụng khi dịch vụ thông báo được kết nối.")}</p>
    <UnavailableToggle title={t("Thông báo trên máy tính")} description={t("Hiển thị thông báo khi có tin nhắn mới.")} />
    <UnavailableToggle title={t("Âm thanh tin nhắn")} description={t("Phát âm thanh khi nhận tin nhắn.")} />
    <UnavailableToggle title={t("Thông báo cuộc gọi")} description={t("Nhận thông báo khi có cuộc gọi đến.")} />
    <UnavailableToggle title={t("Xem trước nội dung")} description={t("Hiển thị nội dung tin nhắn trong thông báo.")} />
  </section>;
}
