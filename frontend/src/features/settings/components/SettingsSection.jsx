export default function SettingsSection({ id, title, children, cardClassName = '' }) {
  return <section className="settings-option-group" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    <div className={`settings-editor ${cardClassName}`.trim()}>{children}</div>
  </section>;
}
