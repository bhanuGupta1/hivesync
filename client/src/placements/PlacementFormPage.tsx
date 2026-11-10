import { MAX_HIVES_PER_PLACEMENT } from '@hivesync/shared';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useData, useOrchards, usePlacement } from '../data/DataProvider';
import type { LocalPlacement } from '../data/placementCommands';
import { PlacementInputError } from '../data/PlacementStore';
import { EmptyState } from '../pages/EmptyState';
import { WarningIcon } from '../ui/icons';
import { todayInNz } from './format';
import './placements.css';

interface Values {
  orchardId: string;
  blockId: string;
  hiveCount: string;
  placedOn: string;
  removeBy: string;
  notes: string;
}

/** New placement (/hives/new) or edit (/hives/:id/edit). Saving works offline. */
export function PlacementFormPage() {
  const { id } = useParams();
  const existing = usePlacement(id ?? '');
  if (id && existing === undefined) return <p role="status">Loading placement…</p>;
  if (id && !existing) {
    return (
      <EmptyState
        title="Placement not found"
        action={
          <Link className="btn btn-primary" to="/hives">
            Back to hives
          </Link>
        }
      >
        It may have been removed.
      </EmptyState>
    );
  }
  return <PlacementForm key={id ?? 'new'} existing={existing ?? null} />;
}

function PlacementForm({ existing: opened }: { existing: LocalPlacement | null }) {
  // Edits are compared with the record as it was when the form opened. A refresh landing while it
  // is open must not turn someone else's newer values into "changes" this person never made.
  const [existing] = useState(opened);
  const { store } = useData();
  const snapshot = useOrchards();
  const navigate = useNavigate();
  const formId = useId();
  const today = todayInNz();
  const [values, setValues] = useState<Values>(() =>
    existing
      ? {
          orchardId: existing.orchardId,
          blockId: existing.blockId,
          hiveCount: String(existing.hiveCount),
          placedOn: existing.placedOn,
          removeBy: existing.removeBy,
          notes: existing.notes,
        }
      : { orchardId: '', blockId: '', hiveCount: '8', placedOn: today, removeBy: '', notes: '' },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const orchards = snapshot?.orchards ?? [];
  const orchard = orchards.find((o) => o.id === values.orchardId);
  const set = (field: keyof Values) => (value: string) =>
    setValues((v) => ({ ...v, [field]: value }));
  const fieldId = (field: string) => `${formId}-${field}`;
  const errorProps = (field: string) =>
    errors[field]
      ? { 'aria-invalid': true as const, 'aria-describedby': `${fieldId(field)}-error` }
      : {};

  // Take keyboard and screen-reader users straight to the first problem.
  useEffect(() => {
    const first = Object.keys(errors)[0];
    if (first) document.getElementById(`${formId}-${first}`)?.focus();
  }, [errors, formId]);

  if (snapshot === undefined) return <p role="status">Loading orchards…</p>;
  if (orchards.length === 0) {
    return (
      <EmptyState
        title="No orchards on this phone yet"
        action={
          <Link className="btn btn-primary" to="/hives">
            Back to hives
          </Link>
        }
      >
        Open HiveSync once with signal so it can download the orchards your business works on.
      </EmptyState>
    );
  }

  const step = (by: number) => {
    const n = Number.parseInt(values.hiveCount, 10);
    const next = Math.min(MAX_HIVES_PER_PLACEMENT, Math.max(1, (Number.isFinite(n) ? n : 0) + by));
    set('hiveCount')(String(next));
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setSaveError(null);
    const hiveCount = Number(values.hiveCount);
    try {
      if (existing) {
        const changes = {
          blockId: values.blockId !== existing.blockId ? values.blockId : undefined,
          hiveCount: hiveCount !== existing.hiveCount ? hiveCount : undefined,
          placedOn: values.placedOn !== existing.placedOn ? values.placedOn : undefined,
          removeBy: values.removeBy !== existing.removeBy ? values.removeBy : undefined,
          notes: values.notes !== existing.notes ? values.notes : undefined,
        };
        // Someone else's change arrived while the form was open: saving would quietly undo it.
        const confirmed = await store.confirmedVersion(existing.id);
        if (confirmed !== null && confirmed !== existing.version) {
          setSaveError(
            'Someone changed this placement while you were editing, so your changes were not saved. Go back to see the latest version, then edit it again.',
          );
          setSaving(false);
          return;
        }
        if (Object.values(changes).some((v) => v !== undefined))
          await store.update(existing.id, changes);
        navigate(`/hives/${existing.id}`, { replace: true });
      } else {
        const newId = await store.create({
          orchardId: values.orchardId,
          blockId: values.blockId,
          hiveCount,
          placedOn: values.placedOn,
          removeBy: values.removeBy,
          notes: values.notes.trim() || undefined,
        });
        navigate(`/hives/${newId}`, { replace: true });
      }
    } catch (err) {
      if (err instanceof PlacementInputError) {
        setErrors(
          Object.fromEntries(err.problems.map((p) => [p.path, friendly(p.path, p.message)])),
        );
      } else {
        console.error(err);
        setSaveError("This phone couldn't save that. Free up some storage space, then try again.");
      }
      setSaving(false);
    }
  };

  const error = (field: string) =>
    errors[field] && (
      <p className="error" id={`${fieldId(field)}-error`}>
        <WarningIcon size={20} /> {errors[field]}
      </p>
    );

  return (
    <div className="stack-lg">
      <div className="stack-sm">
        <h1>{existing ? 'Edit placement' : 'Add placement'}</h1>
        <p className="meta">Saved on this phone straight away; it syncs when you have signal.</p>
      </div>
      <form className="form stack" onSubmit={(e) => void onSubmit(e)} noValidate>
        {saveError && (
          <p className="alert alert-danger" role="alert">
            <WarningIcon /> {saveError}
          </p>
        )}
        <div className="field">
          <label htmlFor={fieldId('orchardId')}>Orchard</label>
          <select
            id={fieldId('orchardId')}
            value={values.orchardId}
            disabled={!!existing}
            onChange={(e) => setValues((v) => ({ ...v, orchardId: e.target.value, blockId: '' }))}
            {...errorProps('orchardId')}
          >
            <option value="">Choose an orchard</option>
            {orchards.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.businessName})
              </option>
            ))}
          </select>
          {existing && (
            <p className="hint">
              To move hives to another orchard, record a collection and add a new placement.
            </p>
          )}
          {error('orchardId')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('blockId')}>Block</label>
          <select
            id={fieldId('blockId')}
            value={values.blockId}
            disabled={!orchard}
            onChange={(e) => set('blockId')(e.target.value)}
            {...errorProps('blockId')}
          >
            <option value="">{orchard ? 'Choose a block' : 'Choose the orchard first'}</option>
            {orchard?.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name} ({b.variety}, {b.hectares} ha)
              </option>
            ))}
          </select>
          {error('blockId')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('hiveCount')}>Number of hives</label>
          <div className="stepper">
            <button
              className="btn btn-secondary"
              type="button"
              aria-label="One fewer hive"
              onClick={() => step(-1)}
            >
              −
            </button>
            <input
              id={fieldId('hiveCount')}
              inputMode="numeric"
              pattern="[0-9]*"
              value={values.hiveCount}
              onChange={(e) => set('hiveCount')(e.target.value.replace(/[^0-9]/g, ''))}
              {...errorProps('hiveCount')}
            />
            <button
              className="btn btn-secondary"
              type="button"
              aria-label="One more hive"
              onClick={() => step(1)}
            >
              +
            </button>
          </div>
          {error('hiveCount')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('placedOn')}>Placed on</label>
          <input
            id={fieldId('placedOn')}
            type="date"
            value={values.placedOn}
            onChange={(e) => set('placedOn')(e.target.value)}
            {...errorProps('placedOn')}
          />
          {error('placedOn')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('removeBy')}>Remove by</label>
          <p className="hint" id={`${fieldId('removeBy')}-hint`}>
            The date the hives need to be out of the block.
          </p>
          <input
            id={fieldId('removeBy')}
            type="date"
            min={values.placedOn || undefined}
            value={values.removeBy}
            onChange={(e) => set('removeBy')(e.target.value)}
            {...errorProps('removeBy')}
            aria-describedby={[
              `${fieldId('removeBy')}-hint`,
              errors.removeBy && `${fieldId('removeBy')}-error`,
            ]
              .filter(Boolean)
              .join(' ')}
          />
          {error('removeBy')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('notes')}>Notes (optional)</label>
          <textarea
            id={fieldId('notes')}
            maxLength={500}
            value={values.notes}
            onChange={(e) => set('notes')(e.target.value)}
            {...errorProps('notes')}
          />
          {error('notes')}
        </div>

        <div className="actions">
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? 'Saving…' : existing ? 'Save changes' : 'Save placement'}
          </button>
          <Link className="btn btn-quiet" to={existing ? `/hives/${existing.id}` : '/hives'}>
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

/** Schema messages are written for the API; a few read better for a person filling in the form. */
function friendly(path: string, message: string) {
  if (path === 'orchardId' || path === 'blockId')
    return path === 'orchardId' ? 'Choose an orchard' : 'Choose a block';
  if ((path === 'placedOn' || path === 'removeBy') && message.startsWith('Use the format'))
    return 'Choose a date';
  if (path === 'hiveCount' && message.toLowerCase().includes('expected'))
    return 'Enter the number of hives';
  return message;
}
