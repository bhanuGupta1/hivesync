import {
  noticeCreateSchema,
  noticeUpdateSchema,
  type NoticeContent,
  type NoticeDto,
  type OrchardDto,
} from '@hivesync/shared';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiRequestError, NetworkError } from '../api/http';
import { useAuth } from '../auth/AuthContext';
import { useData, useOrchards } from '../data/DataProvider';
import { EmptyState } from '../pages/EmptyState';
import { WarningIcon } from '../ui/icons';
import { noticeErrorMessage, useNotices } from './hooks';
import { isoToNzLocal, nzLocalToIso } from './nzTime';
import '../placements/placements.css';

interface Values {
  orchardId: string;
  blockId: string;
  recipientBusinessId: string;
  product: string;
  /** datetime-local values, in New Zealand time */
  plannedStart: string;
  plannedEnd: string;
  beePrecautions: string;
}

const WHEN_EMPTY: Partial<Record<keyof Values, string>> = {
  orchardId: 'Choose the orchard',
  blockId: 'Choose the block being sprayed',
  recipientBusinessId: 'Choose the pollination business to tell',
  plannedStart: 'Enter when spraying starts',
  plannedEnd: 'Enter when spraying finishes',
};

/** New spray notice, edit a draft, or revise a sent notice (orchard managers only). */
export function NoticeFormPage() {
  const { id } = useParams();
  const snapshot = useNotices();
  const orchards = useOrchards();

  if (snapshot === undefined || orchards === undefined) return <p role="status">Loading…</p>;
  const existing = id ? snapshot?.notices.find((n) => n.id === id) : undefined;
  const back = (
    <Link className="btn btn-primary" to="/notices">
      Back to spray notices
    </Link>
  );
  if (id && !existing) {
    return (
      <EmptyState title="Spray notice not found" action={back}>
        It may have been deleted, or it hasn't downloaded to this device yet.
      </EmptyState>
    );
  }
  if (existing?.state === 'cancelled') {
    return (
      <EmptyState title="This spray was cancelled" action={back}>
        A cancelled notice can't be changed. Plan a new spray instead.
      </EmptyState>
    );
  }
  if (!orchards?.orchards.length) {
    return (
      <EmptyState title="No orchards on this device yet" action={back}>
        Open HiveSync once with signal so it can download your orchards.
      </EmptyState>
    );
  }
  return (
    <NoticeForm key={existing?.id ?? 'new'} existing={existing} orchards={orchards.orchards} />
  );
}

function NoticeForm({
  existing: opened,
  orchards,
}: {
  existing?: NoticeDto;
  orchards: OrchardDto[];
}) {
  // Edits are compared with the record as it was when the form opened. A refresh landing while it
  // is open must not turn someone else's newer values (or version) into "changes" this person never made.
  const [existing] = useState(opened);
  const { notices } = useData();
  const { ensureConfirmed } = useAuth();
  const navigate = useNavigate();
  const formId = useId();
  const [values, setValues] = useState<Values>(() =>
    existing
      ? {
          orchardId: existing.orchardId,
          blockId: existing.current.blockId,
          recipientBusinessId: existing.recipientBusinessId,
          product: existing.current.product,
          plannedStart: isoToNzLocal(existing.current.plannedStart),
          plannedEnd: isoToNzLocal(existing.current.plannedEnd),
          beePrecautions: existing.current.beePrecautions,
        }
      : {
          ...emptyValues,
          ...(orchards.length === 1 ? forOrchard(orchards[0]!) : {}),
        },
  );
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const first = Object.keys(errors)[0];
    if (first) document.getElementById(`${formId}-${first}`)?.focus();
  }, [errors, formId]);

  const revising = existing?.state === 'published';
  const orchard = orchards.find((o) => o.id === values.orchardId);
  const set = (field: keyof Values) => (value: string) =>
    setValues((v) => ({ ...v, [field]: value }));
  const fieldId = (field: keyof Values) => `${formId}-${field}`;
  const describedBy = (field: keyof Values, hint?: boolean) =>
    [hint && `${fieldId(field)}-hint`, errors[field] && `${fieldId(field)}-error`]
      .filter(Boolean)
      .join(' ') || undefined;
  const invalid = (field: keyof Values) => (errors[field] ? true : undefined);
  const error = (field: keyof Values) =>
    errors[field] && (
      <p className="error" id={`${fieldId(field)}-error`}>
        <WarningIcon size={20} /> {errors[field]}
      </p>
    );

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrors({});
    setSaveError(null);

    const content: NoticeContent = {
      blockId: values.blockId,
      product: values.product,
      plannedStart: values.plannedStart && nzLocalToIso(values.plannedStart),
      plannedEnd: values.plannedEnd && nzLocalToIso(values.plannedEnd),
      beePrecautions: values.beePrecautions,
    };
    const parsed = existing
      ? noticeUpdateSchema.safeParse({
          baseVersion: existing.version,
          ...changedFields(content, existing.current),
        })
      : noticeCreateSchema.safeParse({
          orchardId: values.orchardId,
          recipientBusinessId: values.recipientBusinessId,
          ...content,
        });
    const problems: Partial<Record<keyof Values, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof Values;
        problems[field] ??= (values[field] === '' && WHEN_EMPTY[field]) || issue.message;
      }
    }
    if (
      content.plannedStart &&
      content.plannedEnd &&
      Date.parse(content.plannedEnd) <= Date.parse(content.plannedStart)
    ) {
      problems.plannedEnd ??= 'Planned finish must be after the planned start';
    }
    if (!parsed.success || Object.keys(problems).length > 0) {
      setErrors(problems);
      return;
    }
    if (existing && Object.keys(parsed.data).length === 1) {
      navigate(`/notices/${existing.id}`, { replace: true });
      return;
    }

    setSaving(true);
    try {
      await ensureConfirmed();
      const saved = (await notices.apply(() =>
        existing
          ? notices.api.update(existing.id, parsed.data as Parameters<typeof notices.api.update>[1])
          : notices.api.create(parsed.data as Parameters<typeof notices.api.create>[0]),
      )) as NoticeDto;
      navigate(`/notices/${saved.id}`, { replace: true });
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        err.code === 'validation_failed' &&
        Array.isArray(err.details)
      ) {
        setErrors(
          Object.fromEntries(
            (err.details as { path: string; message: string }[]).map((p) => [
              p.path.split('.')[0],
              p.message,
            ]),
          ),
        );
      } else if (err instanceof ApiRequestError && err.code === 'notice_too_late') {
        setErrors({ plannedStart: err.message });
      } else if (err instanceof ApiRequestError && err.code === 'version_conflict') {
        void notices.refresh().catch(() => {});
        setSaveError(
          'Someone else changed this notice while you were editing, so your changes were not saved. Open it again to see the latest version.',
        );
      } else {
        setSaveError(
          err instanceof NetworkError
            ? 'No signal. Spray notices are saved on HiveSync, so you need a connection. Your changes are still here.'
            : noticeErrorMessage(err),
        );
      }
      setSaving(false);
    }
  };

  return (
    <div className="stack-lg">
      <div className="stack-sm">
        <h1>
          {revising ? 'Revise spray plan' : existing ? 'Edit draft notice' : 'New spray notice'}
        </h1>
        <p className="meta">
          {revising
            ? `Saving sends revision ${(existing.currentRevision ?? 0) + 1} to the beekeepers, who must acknowledge it again.`
            : 'Saved as a draft. Nothing is sent to beekeepers until you choose Send.'}
        </p>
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
            onChange={(e) => {
              const next = orchards.find((o) => o.id === e.target.value);
              setValues((v) => ({ ...v, ...(next ? forOrchard(next) : forNoOrchard) }));
            }}
            aria-invalid={invalid('orchardId')}
            aria-describedby={describedBy('orchardId')}
          >
            <option value="">Choose an orchard</option>
            {orchards.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          {error('orchardId')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('blockId')}>Block being sprayed</label>
          <select
            id={fieldId('blockId')}
            value={values.blockId}
            disabled={!orchard}
            onChange={(e) => set('blockId')(e.target.value)}
            aria-invalid={invalid('blockId')}
            aria-describedby={describedBy('blockId')}
          >
            <option value="">{orchard ? 'Choose a block' : 'Choose the orchard first'}</option>
            {orchard?.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name} ({b.variety})
              </option>
            ))}
          </select>
          {error('blockId')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('recipientBusinessId')}>Pollination business to tell</label>
          <p className="hint" id={`${fieldId('recipientBusinessId')}-hint`}>
            Their beekeepers see the notice when you send it.
          </p>
          <select
            id={fieldId('recipientBusinessId')}
            value={values.recipientBusinessId}
            disabled={!!existing || !orchard}
            onChange={(e) => set('recipientBusinessId')(e.target.value)}
            aria-invalid={invalid('recipientBusinessId')}
            aria-describedby={describedBy('recipientBusinessId', true)}
          >
            <option value="">{orchard ? 'Choose a business' : 'Choose the orchard first'}</option>
            {orchard?.pollinators.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {error('recipientBusinessId')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('product')}>Product</label>
          <input
            id={fieldId('product')}
            value={values.product}
            maxLength={120}
            autoComplete="off"
            onChange={(e) => set('product')(e.target.value)}
            aria-invalid={invalid('product')}
            aria-describedby={describedBy('product')}
          />
          {error('product')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('plannedStart')}>Spraying starts</label>
          <p className="hint" id={`${fieldId('plannedStart')}-hint`}>
            New Zealand time. Beekeepers must be told at least 24 hours before spraying starts.
          </p>
          <input
            id={fieldId('plannedStart')}
            type="datetime-local"
            value={values.plannedStart}
            onChange={(e) => set('plannedStart')(e.target.value)}
            aria-invalid={invalid('plannedStart')}
            aria-describedby={describedBy('plannedStart', true)}
          />
          {error('plannedStart')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('plannedEnd')}>Spraying finishes</label>
          <input
            id={fieldId('plannedEnd')}
            type="datetime-local"
            value={values.plannedEnd}
            min={values.plannedStart || undefined}
            onChange={(e) => set('plannedEnd')(e.target.value)}
            aria-invalid={invalid('plannedEnd')}
            aria-describedby={describedBy('plannedEnd')}
          />
          {error('plannedEnd')}
        </div>

        <div className="field">
          <label htmlFor={fieldId('beePrecautions')}>Bee precautions</label>
          <p className="hint" id={`${fieldId('beePrecautions')}-hint`}>
            Copy them from the product label, for example "Do not apply while bees are foraging".
          </p>
          <textarea
            id={fieldId('beePrecautions')}
            value={values.beePrecautions}
            maxLength={1000}
            onChange={(e) => set('beePrecautions')(e.target.value)}
            aria-invalid={invalid('beePrecautions')}
            aria-describedby={describedBy('beePrecautions', true)}
          />
          {error('beePrecautions')}
        </div>

        <div className="actions">
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving
              ? 'Saving…'
              : revising
                ? 'Send revised plan'
                : existing
                  ? 'Save draft'
                  : 'Save as draft'}
          </button>
          <Link className="btn btn-quiet" to={existing ? `/notices/${existing.id}` : '/notices'}>
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

const emptyValues: Values = {
  orchardId: '',
  blockId: '',
  recipientBusinessId: '',
  product: '',
  plannedStart: '',
  plannedEnd: '',
  beePrecautions: '',
};

const forNoOrchard = { orchardId: '', blockId: '', recipientBusinessId: '' };

/** Choosing an orchard resets the block, and picks the business when there is only one. */
function forOrchard(orchard: OrchardDto) {
  return {
    orchardId: orchard.id,
    blockId: '',
    recipientBusinessId: orchard.pollinators.length === 1 ? orchard.pollinators[0]!.id : '',
  };
}

/** Only what was changed is sent; times are compared as instants, not as strings. */
function changedFields(next: NoticeContent, current: NoticeContent): Partial<NoticeContent> {
  return Object.fromEntries(
    (Object.keys(next) as (keyof NoticeContent)[])
      .filter((k) =>
        k === 'plannedStart' || k === 'plannedEnd'
          ? !next[k] || Date.parse(next[k]) !== Date.parse(current[k])
          : next[k] !== current[k],
      )
      .map((k) => [k, next[k]]),
  );
}
