import React, { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../context/AuthContext';
import './MarketplaceHero.css';

const API_URL   = process.env.REACT_APP_API_URL || '';
const ENDPOINT  = `${API_URL}/api/announcements/marketplace`;
const TITLE_MAX = 80;
const BODY_MAX  = 600;

// The marketplace banner. The left side holds an announcement block that only
// admins can edit; customers just see it (and nothing at all while it is empty
// or switched off, so the banner looks exactly as it did before).
export default function MarketplaceHero() {
  const { token, user } = useContext(AuthContext);
  const canEdit = !!(user?.isAdmin || user?.isSuperAdmin);

  const [announcement, setAnnouncement] = useState(null);
  const [editing, setEditing]           = useState(false);
  const [draft, setDraft]               = useState({ title: '', body: '', enabled: true });
  const [saving, setSaving]             = useState(false);
  const [error, setError]               = useState('');

  // Send the token when there is one so admins also get a hidden block back
  useEffect(() => {
    let cancelled = false;
    fetch(ENDPOINT, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => r.json())
      .then((data) => { if (!cancelled && data.success) setAnnouncement(data.announcement); })
      .catch(() => { /* banner simply shows without the block */ });
    return () => { cancelled = true; };
  }, [token]);

  const hasContent = !!(announcement && (announcement.title || announcement.body));
  const visibleToCustomers = hasContent && announcement.enabled;
  const showBlock = canEdit || visibleToCustomers;

  const startEdit = () => {
    setDraft({
      title:   announcement?.title || '',
      body:    announcement?.body  || '',
      enabled: announcement ? announcement.enabled : true,
    });
    setError('');
    setEditing(true);
  };

  const save = async (e) => {
    e.preventDefault();
    const title = draft.title.trim();
    const body  = draft.body.trim();
    if (draft.enabled && !title && !body) {
      setError("Add a title or message, or untick 'Show to customers'.");
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res  = await fetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title, body, enabled: draft.enabled }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(
          res.status === 401 || res.status === 403
            ? 'You are not allowed to edit this. Please log in again as an admin.'
            : data.message || 'Could not save. Please try again.'
        );
        return;
      }
      setAnnouncement(data.announcement);
      setEditing(false);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const updated = announcement?.updatedAt
    ? new Date(announcement.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '';

  return (
    <section className={`mp-hero ${showBlock ? 'mp-hero--split' : ''}`}>
      <div className="mp-hero-inner">

        {showBlock && (
          <aside className="mp-announce" aria-label="Announcement">
            <div className="mp-announce-head">
              <span className="mp-announce-label">📢 Announcement</span>
              {canEdit && !editing && (
                <button type="button" className="mp-announce-edit" onClick={startEdit}>
                  {hasContent ? 'Edit' : 'Add'}
                </button>
              )}
            </div>

            {editing ? (
              <form className="mp-announce-form" onSubmit={save}>
                <label htmlFor="mp-announce-title">Title</label>
                <input
                  id="mp-announce-title"
                  type="text"
                  value={draft.title}
                  maxLength={TITLE_MAX}
                  placeholder="e.g. Grand opening this Saturday"
                  onChange={(e) => { setDraft({ ...draft, title: e.target.value }); setError(''); }}
                />

                <label htmlFor="mp-announce-body">Message</label>
                <textarea
                  id="mp-announce-body"
                  rows={5}
                  value={draft.body}
                  maxLength={BODY_MAX}
                  placeholder="What do you want customers to know?"
                  onChange={(e) => { setDraft({ ...draft, body: e.target.value }); setError(''); }}
                />
                <div className="mp-announce-count">{draft.body.length}/{BODY_MAX}</div>

                <label className="mp-announce-check">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                  />
                  Show to customers
                </label>

                {error && <div className="mp-announce-error" role="alert">{error}</div>}

                <div className="mp-announce-actions">
                  <button type="submit" className="mp-announce-save" disabled={saving}>
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                  <button type="button" className="mp-announce-cancel" onClick={() => setEditing(false)} disabled={saving}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : hasContent ? (
              <>
                {announcement.title && <h2 className="mp-announce-title">{announcement.title}</h2>}
                {announcement.body  && <p className="mp-announce-body">{announcement.body}</p>}
                <div className="mp-announce-meta">
                  {canEdit && !announcement.enabled && (
                    <span className="mp-announce-badge">Hidden from customers</span>
                  )}
                  {updated && <span className="mp-announce-updated">Updated {updated}</span>}
                </div>
              </>
            ) : (
              <p className="mp-announce-empty">
                No announcement yet. Click <strong>Add</strong> to write one — only admins can see this box until you do.
              </p>
            )}
          </aside>
        )}

        <div className="mp-hero-content">
          <h1 className="mp-hero-title">SSAYE GROCERY CLUB</h1>
          <p className="mp-hero-tagline">Empowering communities through authentic South Asian flavours</p>
          <p className="mp-hero-subtitle">
            Ssaye Grocery Club delivers an authentic South Asian shopping experience — fresh produce,
            premium spices, trusted brands and frozen favourites, all in one place.
          </p>
        </div>
      </div>
    </section>
  );
}
