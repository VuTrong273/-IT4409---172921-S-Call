import { useEffect, useId, useRef, useState } from 'react';
import { Icon, IconButton } from './ChatPrimitives.jsx';
import { attachmentDetails, countMessageCharacters, MESSAGE_CHARACTER_LIMIT } from '../chatModel.js';
import ActionIcon from './ConversationActionIcon.jsx';
const emojis = ['😊', '❤️', '👍', '😂', '👋', '🎉', '🔥', '✨'];

export default function MessageComposer({ draft, reply, onCancelReply, onDraftChange, onSend, onImage, sendWithEnter = true }) {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [error, setError] = useState('');
  const composerRef = useRef(null);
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
  function send(event) {
    event.preventDefault();
    if (!canSend) return;
    if (!onSend(attachments.map((item) => item.file))) return;
    clearAttachments(); setEmojiOpen(false); setError(''); composerRef.current?.focus();
  }
  function attach(event) {
    const files = Array.from(event.target.files ?? []);
    const valid = files.filter((file) => file.size <= 20 * 1024 * 1024);
    setError(valid.length !== files.length ? 'Một số tệp vượt quá 20 MB và chưa được thêm.' : '');
    const selected = valid.map((file) => {
      const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      if (url) urls.current.add(url);
      return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, url };
    });
    setAttachments((current) => [...current, ...selected]);
    event.target.value = '';
  }
  function remove(item) {
    if (item.url) { URL.revokeObjectURL(item.url); urls.current.delete(item.url); }
    setAttachments((current) => current.filter((entry) => entry.id !== item.id));
  }
  function keyDown(event) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!event.shiftKey && (event.ctrlKey || event.metaKey || (sendWithEnter && !event.altKey))) send(event);
  }
  return <div className="chat-composer-wrap" onKeyDown={(event) => { if (event.key === 'Escape') setEmojiOpen(false); }}>
    {reply && <div className="chat-composer-reply">
      <div className="chat-message-quote"><strong>Trả lời {reply.sender}</strong><span>{reply.text}</span></div>
      <button type="button" className="chat-message-action" onClick={onCancelReply} aria-label="Hủy trả lời">×</button>
    </div>}
    {attachments.length > 0 && <ul className="chat-attachment-tray" aria-label="Tệp chờ gửi">
      {attachments.map((item, index) => <li key={item.id} className={`chat-pending-file ${item.url ? 'is-image' : ''}`}>
        {item.url
          ? <button type="button" className="chat-pending-image" aria-label={`Xem ảnh đính kèm ${index + 1}`}
            onClick={() => onImage({ url: item.url, name: item.file.name })}><img src={item.url} alt="" /></button>
          : <>
            <span className="chat-file-icon"><ActionIcon name="file" /></span>
            <span className="chat-pending-details"><strong>Tệp đính kèm</strong><small>{attachmentDetails(item.file)}</small></span>
          </>}
        <button type="button" className="chat-pending-remove" onClick={() => remove(item)} aria-label={`Bỏ ${item.url ? 'ảnh' : 'tệp'} đính kèm ${index + 1}`}>
          <ActionIcon name="close" />
        </button>
      </li>)}
    </ul>}
    {error && <p className="chat-compose-error" role="alert">{error}</p>}
    {textTooLong && <p id={lengthErrorId} className="chat-compose-error" role="alert">Tin nhắn tối đa {MESSAGE_CHARACTER_LIMIT.toLocaleString('vi-VN')} ký tự. Hãy rút ngắn nội dung trước khi gửi.</p>}
    <form className="chat-composer" onSubmit={send}>
      <div className="chat-compose-field">
        <IconButton name="attach" label="Đính kèm ảnh hoặc tệp" onClick={() => fileRef.current?.click()} />
        <input ref={fileRef} type="file" multiple hidden onChange={attach} />
        <textarea ref={composerRef} aria-label="Nội dung tin nhắn" aria-invalid={textTooLong} aria-describedby={textTooLong ? lengthErrorId : undefined} placeholder="Viết tin nhắn…" rows={Math.min(4, draft.split('\n').length)} value={draft} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={keyDown} />
        <div className="chat-emoji-anchor"><IconButton name="emoji" label="Chọn biểu tượng cảm xúc" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((current) => !current)} />{emojiOpen && <div className="chat-popover chat-emojis">{emojis.map((emoji) => <button type="button" key={emoji} aria-label={`Chèn ${emoji}`} onClick={() => { onDraftChange((current) => current + emoji); composerRef.current?.focus(); }}>{emoji}</button>)}</div>}</div>
      </div>
      <button className="chat-send" type="submit" aria-label="Gửi tin nhắn" disabled={!canSend}><Icon name="send" /></button>
    </form>
  </div>;
}
