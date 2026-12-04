import SettingsSection from './SettingsSection.jsx';
import { useSettingsLanguage } from '../settingsLanguage.js';
import { useEffect, useRef, useState } from 'react';
import useDeviceCheck from '../hooks/useDeviceCheck.js';
import MenuSelect from '../../../components/MenuSelect.jsx';

export default function CallSettings() {
  const { t } = useSettingsLanguage();
  const check = useDeviceCheck();
  const [microphone, setMicrophone] = useState('');
  const [camera, setCamera] = useState('');
  const videoRef = useRef(null);
  const testingMic = check.kind === 'audio';
  const testingCamera = check.kind === 'video';
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = check.stream;
    return () => { video.srcObject = null; };
  }, [check.stream, testingCamera]);
  function selectDevice(kind, value) {
    check.stop();
    if (kind === 'audio') setMicrophone(value);
    else setCamera(value);
  }
  function deviceOptions(kind, label) {
    return [
      { value: '', label: t("Mặc định của thiết bị") },
      ...check.devices.filter((device) => device.kind === kind && device.deviceId).map((device, index) => ({
        value: device.deviceId,
        label: device.label || `${label} ${index + 1}`,
      })),
    ];
  }
  return <div className="settings-sections">
    <SettingsSection id="microphone-label" title={t("Micrô")} cardClassName="settings-device-card">
      <div className="settings-device-actions">
        <MenuSelect label={t("Micrô")} value={microphone} options={deviceOptions('audioinput', t("Micrô"))}
          disabled={check.busy} onChange={(value) => selectDevice('audio', value)} />
        <button type="button" className="settings-button settings-button-secondary" disabled={check.busy || !check.supported}
          aria-label={testingMic ? t("Dừng kiểm tra mic") : t("Kiểm tra mic")}
          onClick={() => testingMic ? check.stop() : check.start('audio', microphone)}>
          {testingMic ? t("Dừng") : t("Kiểm tra")}
        </button>
      </div>
      {testingMic && <div className="settings-mic-level">
        <span>{t("Mức âm thanh micrô")}</span>
        <progress max="100" value={check.level} aria-label={t("Mức âm thanh micrô")} />
      </div>}
    </SettingsSection>
    <SettingsSection id="camera-label" title="Camera" cardClassName="settings-device-card">
      <div className="settings-device-actions">
        <MenuSelect label="Camera" value={camera} options={deviceOptions('videoinput', 'Camera')}
          disabled={check.busy} onChange={(value) => selectDevice('video', value)} />
        <button type="button" className="settings-button settings-button-secondary" disabled={check.busy || !check.supported}
          aria-label={testingCamera ? t("Dừng kiểm tra camera") : t("Kiểm tra camera")}
          onClick={() => testingCamera ? check.stop() : check.start('video', camera)}>
          {testingCamera ? t("Dừng") : t("Kiểm tra")}
        </button>
      </div>
      {testingCamera && <div className="settings-camera-preview">
        <video ref={videoRef} autoPlay muted playsInline aria-label={t("Hình ảnh kiểm tra camera")} />
      </div>}
    </SettingsSection>
    {check.busy && <div className="settings-device-status"><span role="status">{t("Đang chờ thiết bị…")}</span>
      <button type="button" className="settings-button settings-button-secondary" onClick={check.stop}>{t("Hủy")}</button>
    </div>}
    {check.error && <p className="settings-error" role="alert">{t(check.error)}</p>}
  </div>;
}
