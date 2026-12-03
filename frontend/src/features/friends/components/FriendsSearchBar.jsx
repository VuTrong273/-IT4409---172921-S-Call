import FriendIcon from './FriendIcon.jsx';

export default function FriendsSearchBar({ value, onChange, onClear, inputRef, discover = false, placeholder }) {
  const label = placeholder ?? (discover ? 'Tên đăng nhập hoặc email' : 'Tìm theo tên hoặc tên đăng nhập');
  return <div className="friends-search-form" role="search" aria-label={discover ? 'Tìm người dùng' : 'Tìm trong danh sách'}>
      <div className="friends-search-field">
        <FriendIcon name="search" />
        <input
          ref={inputRef}
          aria-label={label}
          placeholder={label}
          value={value} maxLength={100} autoCapitalize="none" spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
        {value && <button type="button" className="friends-clear-search" aria-label="Xóa từ khóa" onClick={onClear}>×</button>}
      </div>
    </div>;
}
