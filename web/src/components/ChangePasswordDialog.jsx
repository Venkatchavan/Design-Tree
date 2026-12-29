// 29 Dec 2026: anyone can change their own password from the sign-in page with their current password.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { changePasswordApi } from '../lib/api.js';
import Modal from './Modal.jsx';

export default function ChangePasswordDialog({ email: initialEmail = '', onClose, onChanged }) {
  const [form, setForm] = useState({ email: initialEmail, currentPassword: '', newPassword: '', repeat: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: changePasswordApi,
    onSuccess: () => onChanged(form.email.trim()),
    onError: (e) => setError(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    if (save.isPending) return;
    if (form.newPassword.length < 8) return setError('The new password needs at least 8 characters.');
    if (form.newPassword !== form.repeat) return setError('The two new passwords are not the same.');
    setError('');
    save.mutate({ email: form.email.trim(), currentPassword: form.currentPassword, newPassword: form.newPassword });
  };
  const field = (key, label, type, autoComplete) => (
    <div className="form-row">
      <label className="form-label" htmlFor={`cp-${key}`}>{label}</label>
      <input id={`cp-${key}`} className="form-input" type={type} autoComplete={autoComplete} required value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
    </div>
  );
  const kind = show ? 'text' : 'password';
  return (
    <Modal title="Change password" onClose={onClose}>
      <form onSubmit={submit}>
        {field('email', 'Work email', 'email', 'username')}
        {field('currentPassword', 'Current password', kind, 'current-password')}
        {field('newPassword', 'New password (at least 8 characters)', kind, 'new-password')}
        {field('repeat', 'New password again', kind, 'new-password')}
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 12 }}>
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
        </label>
        {error && <div className="login-error" role="alert" style={{ display: 'block' }}>{error}</div>}
        <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Change password'}</button>
      </form>
    </Modal>
  );
}
