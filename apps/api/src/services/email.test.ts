import { describe, expect, it } from 'vitest';
import { composeMail, mailSettings, webAddress } from './email.js';

describe('mailSettings', () => {
  const full = { SMTP_HOST: 'smtp.example.com', SMTP_USER: 'me@example.com', SMTP_PASSWORD: 'secret' };
  it('needs a host, user and password, and sends from the user by default', () => {
    expect(mailSettings(full)).toEqual({ host: 'smtp.example.com', port: 587, user: 'me@example.com', password: 'secret', from: 'me@example.com' });
    expect(mailSettings({})).toBeNull();
    expect(mailSettings({ ...full, SMTP_PASSWORD: ' ' })).toBeNull();
    expect(mailSettings({ ...full, SMTP_HOST: '' })).toBeNull();
  });
  it('needs a sender address when the user name is not one', () => {
    expect(mailSettings({ ...full, SMTP_USER: 'apikey' })).toBeNull();
    expect(mailSettings({ ...full, SMTP_USER: 'apikey', EMAIL_FROM: 'pumps@example.com' })?.from).toBe('pumps@example.com');
  });
  it('reads the port', () => {
    expect(mailSettings({ ...full, SMTP_PORT: '465' })?.port).toBe(465);
    expect(mailSettings({ ...full, SMTP_PORT: 'x' })?.port).toBe(587);
  });
  it('takes a mail server on this machine without a password', () => {
    expect(mailSettings({ SMTP_HOST: 'localhost', EMAIL_FROM: 'a@b.invalid' })).not.toBeNull();
  });
});

describe('webAddress', () => {
  it('is the first web origin, without a slash at the end', () => {
    expect(webAddress('https://a.example/, https://b.example')).toBe('https://a.example');
    expect(webAddress(undefined)).toBe('http://localhost:5173');
  });
});

describe('composeMail', () => {
  it('has the link in both forms of every email', () => {
    const link = 'https://app.example/x#abc';
    for (const m of [
      composeMail({ kind: 'signup', link }), composeMail({ kind: 'reset', link }), composeMail({ kind: 'verify', link }),
      composeMail({ kind: 'has_account', signIn: link, reset: link }), composeMail({ kind: 'invite', link, company: 'A', invitedBy: null, days: 7 }),
    ]) {
      expect(m.text).toContain(link);
      expect(m.html).toContain(`href="${link}"`);
    }
  });
  it('keeps typed names on one line and out of the markup', () => {
    const m = composeMail({ kind: 'invite', link: 'https://a.example', company: 'Acme\r\nBcc: x@y.z', invitedBy: '<img src=x>', days: 7 });
    expect(m.subject).toBe('Invitation to join Acme Bcc: x@y.z');
    expect(m.html).not.toContain('<img');
  });
});
