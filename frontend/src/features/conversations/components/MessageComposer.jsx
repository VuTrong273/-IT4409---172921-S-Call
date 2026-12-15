import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon, IconButton } from './ChatPrimitives.jsx';
import { attachmentDetails, countMessageCharacters, MESSAGE_CHARACTER_LIMIT } from '../chatModel.js';
import ActionIcon from './ConversationActionIcon.jsx';
const emojis = ['😊', '❤️', '👍', '😂', '👋', '🎉', '🔥', '✨'];

export default function MessageComposer({ draft, reply, onCancelReply, onDraftChange, onSend, onImage, onTypingChange, onStopTyping }) {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [error, setError] = useState('');
  const [sendFailed, setSendFailed] = useState(false);
  const composerRef = useRef(null);
  const sending = useRef(false);
  const fileRef = useRef(null);
  const urls = useRef(new Set());
  const lengthErrorId = useId();
  const text = draft.trim();
  const textTooLong = countMessageCharacters(text) > MESSAGE_CHARACTER_LIMIT;
  const canSend = !textTooLong && Boolean(text || attachments.length);
  useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);
  useEffect(() => { if (reply) composerRef.current?.focus({ preventScroll: true }); }, [reply?.id]);
  function clearAttachments() {
    urls.current.forEach(URL.revokeObjectURL); urls.current.clear(); setAttachments([]);
  }
  function editDraft(value) {
    onDraftChange(value);
    onTypingChange?.(value);
  }
  async function send() {
    if (!canSend || sending.current) return;
    sending.current = true;
    try {
      onStopTyping?.();
      if (!await onSend(attachments.map((item) => item.file))) {
        setSendFailed(true);
        return;
      }
    } catch (failure) {
      setSendFailed(failure?.code !== 'UNSUPPORTED_FILE_TYPE');
      return;
    } finally {
      sending.current = false;
    }
    clearAttachments(); setEmojiOpen(false); setError(''); setSendFailed(false); composerRef.current?.focus();
  }
  function preparePreview(file) {
    if (!file.type.startsWith('image/')) return { url: null, previewFailed: false };
    try {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { url, previewFailed: false };
    } catch {
      return { url: null, previewFailed: true };
    }
  }
  function releasePreview(url) {
    if (urls.current.delete(url)) URL.revokeObjectURL(url);
  }
  function updatePreview(id, preview) {
    setAttachments((current) => current.map((item) => item.id === id ? { ...item, ...preview } : item));
  }
  function attach(event) {
    const files = Array.from(event.target.files ?? []);
    const valid = files.filter((file) => file.size <= 20 * 1024 * 1024);
    setError(valid.length !== files.length ? t("Một số tệp vượt quá 20 MB và chưa được thêm.") : '');
    setSendFailed(false);
    const selected = valid.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, ...preparePreview(file),
    }));
    setAttachments((current) => [...current, ...selected]);
    event.target.value = '';
  }
  function remove(item) {
    releasePreview(item.url);
    setSendFailed(false);
    setAttachments((current) => current.filter((entry) => entry.id !== item.id));
  }
  function keyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (canSend) event.currentTarget.form?.requestSubmit();
  }
  return <div className="chat-composer-wrap" onKeyDown={(event) => { if (event.key === 'Escape') setEmojiOpen(false); }}>
    {reply && <div className="chat-composer-reply">
      <div className="chat-message-quote"><strong>{t("Trả lời ")}{reply.sender}</strong><span>{reply.text}</span></div>
      <button type="button" className="chat-message-action" onClick={onCancelReply} aria-label={t("Hủy trả lời")}>×</button>
    </div>}
    {attachments.length > 0 && <ul className="chat-attachment-tray" aria-label={t("Tệp chờ gửi")}>
      {attachments.map((item, index) => <li key={item.id} className={`chat-pending-file ${item.url ? 'is-image' : ''}`}>
        {item.url
          ? <button type="button" className="chat-pending-image" aria-label={t("Xem ảnh đính kèm {#}", index + 1)}
            onClick={() => onImage({ url: item.url, name: item.file.name })}><img src={item.url} alt="" onError={() => {
              releasePreview(item.url);
              updatePreview(item.id, { url: null, previewFailed: true });
            }} /></button>
          : <>
            <span className="chat-file-icon"><ActionIcon name="file" /></span>
            <div className="chat-pending-details">
              <strong>{t("Tệp đính kèm")}</strong>
              {item.previewFailed ? <div className="chat-compose-retry">
                <span role="alert">{t("Không tạo được bản xem trước.")}</span>
                <button type="button" onClick={() => updatePreview(item.id, preparePreview(item.file))}>{t("Thử lại")}</button>
              </div> : <small>{attachmentDetails(item.file)}</small>}
            </div>
          </>}
        <button type="button" className="chat-pending-remove" onClick={() => remove(item)} aria-label={t("Bỏ {#} đính kèm {#}", item.url ? t("ảnh") : t("tệp"), index + 1)}>
          <ActionIcon name="close" />
        </button>
      </li>)}
    </ul>}
    {error && <p className="chat-compose-error" role="alert">{error}</p>}
    {sendFailed && <div className="chat-compose-error chat-compose-retry">
      <span role="alert">{t(attachments.length ? "Không gửi được tệp đính kèm." : "Không gửi được tin nhắn.")}</span>
      <button type="button" disabled={!canSend} onClick={send}>{t("Thử lại")}</button>
    </div>}
    {textTooLong && <p id={lengthErrorId} className="chat-compose-error" role="alert">{t("Tin nhắn tối đa ")}{MESSAGE_CHARACTER_LIMIT.toLocaleString(workspaceLocale())}{t(" ký tự. Hãy rút ngắn nội dung trước khi gửi.")}</p>}
    <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <IconButton name="attach" label={t("Đính kèm ảnh hoặc tệp")} onClick={() => fileRef.current?.click()} />
      <input ref={fileRef} type="file" multiple hidden onChange={attach} />
      <div className="chat-compose-field">
        <textarea ref={composerRef} aria-label={t("Nội dung tin nhắn")} aria-invalid={textTooLong} aria-describedby={textTooLong ? lengthErrorId : undefined} placeholder={t("Viết tin nhắn…")} rows={Math.min(4, draft.split('\n').length)} value={draft} onChange={(event) => { setSendFailed(false); editDraft(event.target.value); }} onBlur={onStopTyping} onKeyDown={keyDown} />
      </div>
      <div className="chat-emoji-anchor">
        <IconButton name="emoji" label={t("Chọn biểu tượng cảm xúc")} aria-expanded={emojiOpen} onClick={() => setEmojiOpen((current) => !current)} />
        {emojiOpen && <div className="chat-popover chat-emojis">{emojis.map((emoji) => <button type="button" key={emoji} aria-label={t("Chèn {#}", emoji)} onClick={() => { editDraft(draft + emoji); composerRef.current?.focus(); }}>{emoji}</button>)}</div>}
      </div>
      <button className="chat-send" type="submit" aria-label={t("Gửi tin nhắn")} disabled={!canSend}><Icon name="send" /></button>
    </form>
  </div>;
}
