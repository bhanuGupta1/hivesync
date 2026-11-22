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

function NoticeForm({ existing, orchards }: { existing?: NoticeDto; orchards: OrchardDto[] }) {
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
