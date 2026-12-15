export default function ErrorLine({ error }) {
  return error ? <div className="login-error" role="alert" style={{ display: 'block' }}>{error.message ?? String(error)}</div> : null;
}
