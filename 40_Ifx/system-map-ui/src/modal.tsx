import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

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
}) => (
  <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent
      aria-label={label}
      className="flex max-h-[86vh] w-[min(900px,92vw)] flex-col gap-3 overflow-auto p-5 sm:max-w-none"
    >
      <div className="flex items-center gap-3 pr-8">
        {actions}
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <DialogTitle className="text-base whitespace-nowrap">{title}</DialogTitle>
          {subtitle && (
            <DialogDescription className="text-sm [overflow-wrap:anywhere]">
              {subtitle}
            </DialogDescription>
          )}
        </div>
      </div>
      {children}
    </DialogContent>
  </Dialog>
);
