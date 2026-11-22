import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * A modal confirmation built on <dialog>, so focus is trapped and Escape cancels. The confirm
 * button is the destructive one, filled only here (DESIGN.md).
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal?.();
    if (!open && dialog.open) dialog.close?.();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {open && (
        <div className="stack">
          <h2 id={titleId}>{title}</h2>
          <div className="stack-sm">{children}</div>
          <div className="confirm-actions">
            <button className="btn btn-secondary" type="button" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <button
              className="btn btn-destructive btn-filled"
              type="button"
              onClick={onConfirm}
              disabled={busy}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
