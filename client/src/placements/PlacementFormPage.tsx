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

function PlacementForm({ existing }: { existing: LocalPlacement | null }) {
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
