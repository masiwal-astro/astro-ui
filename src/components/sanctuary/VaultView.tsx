import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BirthForm, emptyDraft, toProfileDraft, validateDraft, type BirthDraft } from '../BirthForm';
import { ConfirmDialog, pushToast } from '../Feedback';
import { ExampleMark } from '../Marks';
import { isoToDisplayDob } from '../../lib/dob';
import { formatBirthLine } from '../../lib/formatBirth';
import { astrology, auth, type Account, type BirthProfile, type ChatEntry } from '../../services';
import { clearPending, readPending, type PendingBirth } from '../../services/pending';
import type { Relationship } from '../../content/site';

function draftFromProfile(profile: BirthProfile): BirthDraft {
  return emptyDraft({
    name: profile.name,
    relationship: profile.relationship,
    gender: profile.gender,
    date: isoToDisplayDob(profile.date),
    time: profile.time ?? '',
    timeUnknown: profile.timeUnknown,
    uncertaintyMinutes: profile.uncertaintyMinutes ?? 15,
    place: profile.place,
    language: profile.language,
    tzOffset: profile.tzOffset ?? '+05:30',
    tzName: profile.tzName,
    lat: profile.lat ?? null,
    lon: profile.lon ?? null,
  });
}

function draftFromPending(pending: PendingBirth | null, relationship: Relationship): BirthDraft {
  return emptyDraft({
    relationship,
    date: isoToDisplayDob(pending?.date ?? ''),
    time: pending?.time ?? '',
    timeUnknown: pending?.unknownTime ?? false,
    place: pending?.place ?? '',
    tzOffset: pending?.tzOffset ?? '+05:30',
    tzName: pending?.tzName,
    lat: pending?.lat ?? null,
    lon: pending?.lon ?? null,
  });
}

function defaultRelationship(account: Account): Relationship {
  return account.profiles.some((profile) => profile.relationship === 'Self') ? 'Spouse' : 'Self';
}

export function VaultView({
  account,
  profile,
  startOpen,
  editId,
}: {
  account: Account | null;
  profile: BirthProfile | null;
  startOpen: boolean;
  editId?: string | null;
}) {
  const editing = account?.profiles.find((item) => item.id === editId) ?? null;
  const [open, setOpen] = useState(startOpen || !!editing);
  const [editingId, setEditingId] = useState<string | null>(editing?.id ?? null);
  const [draft, setDraft] = useState<BirthDraft>(() => editing ? draftFromProfile(editing) : draftFromPending(readPending(), account ? defaultRelationship(account) : 'Self'));
  const [errors, setErrors] = useState<Partial<Record<keyof BirthDraft, string>>>({});
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<BirthProfile | null>(null);

  const beginAdd = () => {
    setEditingId(null);
    setDraft(emptyDraft({ relationship: account ? defaultRelationship(account) : 'Self' }));
    setErrors({});
    setSubmitError('');
    setOpen(true);
  };

  const beginEdit = (item: BirthProfile) => {
    setEditingId(item.id);
    setDraft(draftFromProfile(item));
    setErrors({});
    setSubmitError('');
    setOpen(true);
  };

  if (!account) {
    return (
      <div className="stack">
        <div className="panel-head"><div><p className="label">Family Vault</p><h2>Saved profiles</h2></div></div>
        <p>Sign in to save charts for yourself, your spouse, children, parents, or business partners — synced privately across devices.</p>
        <p className="muted">Guest mode displays the published fictional chart{profile ? ` (${profile.name})` : ''}.</p>
        <Link className="btn btn--primary" to="/signup">Begin free — 10 credits</Link>
      </div>
    );
  }

  const selfCount = account.profiles.filter((item) => item.relationship === 'Self' && item.id !== editingId).length;
  const anotherSelf = draft.relationship === 'Self' && selfCount > 0;

  const save = async () => {
    const nextErrors = validateDraft(draft);
    setErrors(nextErrors);
    setSubmitError('');
    if (Object.keys(nextErrors).length) return;
    const next = toProfileDraft(draft);
    setSaving(true);
    try {
      if (editingId) {
        astrology.invalidateProfileCache(editingId);
        await auth.updateProfile(editingId, next);
        pushToast(`Updated ${next.name}.`);
      } else {
        const created = await auth.addProfile(next);
        // Warm ephemeris caches in background
        astrology.chart(created, 'D1').catch(() => {});
        astrology.dasha(created).catch(() => {});
        pushToast(`Now viewing ${created.name} (${created.relationship}).`);
      }
      clearPending();
      setDraft(emptyDraft({ relationship: defaultRelationship(auth.getAccount() ?? account) }));
      setEditingId(null);
      setOpen(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to save birth chart.');
    } finally {
      setSaving(false);
    }
  };

  const removeNow = async (item: BirthProfile) => {
    const wasActive = account.activeProfileId === item.id;
    const thread: ChatEntry[] = account.threads[item.id] ?? [];
    setRemoving(true);
    try {
      astrology.invalidateProfileCache(item.id);
      await auth.removeProfile(item.id);
      setPendingRemove(null);
      pushToast(`${item.name} removed.`, {
        ms: 8000,
        actionLabel: 'Undo',
        onAction: () => {
          void auth.restoreProfile(item, thread, wasActive).catch(() => {
            pushToast('Could not restore profile.');
          });
        },
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to remove chart.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="stack">
      <div className="panel-head">
        <div>
          <p className="label">Family Vault</p>
          <h2>{account.profiles.length} saved {account.profiles.length === 1 ? 'chart' : 'charts'}</h2>
        </div>
        <button type="button" className="btn btn--ghost" onClick={() => (open ? setOpen(false) : beginAdd())}>
          {open ? 'Close form' : 'Add family chart'}
        </button>
      </div>

      <ul className="vault-list">
        {account.profiles.map((item) => (
          <li key={item.id} className={item.id === account.activeProfileId ? 'is-active' : undefined}>
            <div>
              <strong>{item.name}</strong>
              {item.example && <ExampleMark />}
              {item.isRectified && <span className="mark">Rectified</span>}
              <p>{item.relationship}{item.example ? '' : ` · ${item.gender}`} · {formatBirthLine(item)}</p>
              {item.example && <p className="muted">Fictional subject. Charts use only the birth facts printed on dashaastro.com.</p>}
            </div>
            <div className="row-actions">
              {item.id !== account.activeProfileId && (
                <button type="button" className="btn btn--primary" onClick={() => auth.setActiveProfile(item.id)}>Use chart</button>
              )}
              {!item.example && (
                <button type="button" className="btn btn--ghost" onClick={() => beginEdit(item)}>Edit details</button>
              )}
              <button type="button" className="btn btn--text btn--danger-quiet" onClick={() => setPendingRemove(item)}>Delete profile</button>
            </div>
          </li>
        ))}
      </ul>

      {account.profiles.length === 0 && <p>No charts yet. Add your first birth details, or open the published example.</p>}
      {!account.profiles.some((item) => item.example) && (
        <button type="button" className="btn btn--ghost" onClick={() => { auth.addExampleProfile(); pushToast('Now viewing Aarav Verma (example).'); }}>
          Open published example chart
        </button>
      )}

      {open && (
        <form className="vault-form" onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
          <h3>{editingId ? 'Edit details' : 'Birth details'}</h3>
          <BirthForm idPrefix="vault" draft={draft} errors={errors} onChange={(next) => { setDraft(next); setErrors({}); }} />
          {anotherSelf && <p className="form-hint">Another chart is already marked as Self.</p>}
          {submitError && <p className="form-error" role="alert">{submitError}</p>}
          <div className="form-dock">
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? 'Saving chart…' : 'Save chart'}
            </button>
            <button type="button" className="btn btn--text" disabled={saving} onClick={() => { setOpen(false); setEditingId(null); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {pendingRemove && (
        <ConfirmDialog
          title={`Delete ${pendingRemove.name}'s profile?`}
          danger
          confirmLabel={removing ? 'Deleting…' : 'Delete profile'}
          onCancel={() => { if (!removing) setPendingRemove(null); }}
          onConfirm={() => void removeNow(pendingRemove)}
          body={`${account.profiles.length === 1 ? 'This is your only chart. Your dashboard will have no active chart until you add another. ' : ''}This deletes ${pendingRemove.name}'s birth profile from your Family Vault.`}
        />
      )}
    </div>
  );
}
