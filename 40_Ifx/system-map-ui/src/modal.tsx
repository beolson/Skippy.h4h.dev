import { type ReactNode, useEffect } from "react";

/** A window over the page. It closes on ×, Esc or a click outside it. */
export const Modal = ({
  title,
  subtitle,
  label,
  actions,
  onClose,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  /** For screen readers. */
  label: string;
  /** Buttons before the title, such as Back. */
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          {actions}
          <div className="modal-title">
            <h2>{title}</h2>
            {subtitle && <span className="muted">{subtitle}</span>}
          </div>
          <button type="button" className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
