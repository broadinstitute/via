import { useEffect, useId, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import colors, { alpha } from "../../libs/colors";
import * as Style from "../../libs/style";
import { CloseIcon } from "../icons";
import Clickable from "./Clickable";

const MODAL_WIDTH = 520;

const styles = {
  // Above the app drawer's scrim and panel (100, 101), since a modal can open from anywhere.
  scrim: {
    position: "fixed",
    inset: 0,
    zIndex: 200,
    background: alpha(colors.brandNavy, 0.28),
  },
  // Centred, and never taller than the window: the body scrolls instead.
  frame: {
    position: "fixed",
    inset: 0,
    zIndex: 201,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    pointerEvents: "none",
  },
  dialog: {
    display: "flex",
    flexDirection: "column",
    width: MODAL_WIDTH,
    maxWidth: "100%",
    maxHeight: "100%",
    background: colors.surface2,
    border: `1px solid ${colors.border}`,
    borderRadius: Style.panelRadius,
    boxShadow: Style.shadows.raised,
    color: colors.textBody,
    textAlign: "left",
    cursor: "auto",
    pointerEvents: "auto",
    outline: "none",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    flexShrink: 0,
    padding: "14px 16px 14px 20px",
    borderBottom: `1px solid ${colors.border}`,
  },
  title: {
    ...Style.elements.panelTitle,
    margin: 0,
  },
  close: {
    ...Style.buttons.icon,
    padding: 5,
    margin: -5,
    borderRadius: 6,
    color: colors.textPrimary,
  },
  body: {
    padding: 20,
    overflowY: "auto",
    fontSize: 13,
    lineHeight: 1.55,
  },
} as const satisfies Record<string, CSSProperties>;

/** What Tab can land on inside the dialog, for keeping focus there while it's open. */
const FOCUSABLE =
  'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  /** Names the dialog, in its header and to assistive technology. */
  title: string;
  /** Fired by the close button, Escape, and a click on the scrim. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * A centred dialog over a dimmed page. Mount it to open it and unmount it to close it.
 *
 * Rendered into document.body, so no table cell or clipped container around its trigger can
 * crop it. React still bubbles its events up the component tree, though, so clicks and keys are
 * stopped at its root: without that, a click inside a modal opened from a variant row would
 * also toggle the row, and typing in it would reach the page's own shortcuts (Review's arrow
 * keys). While open it locks page scrolling, keeps Tab inside itself, and closes on Escape; on
 * closing, focus goes back to whatever opened it. Focus starts on the dialog and can't leave it,
 * so its own keys are handled at its root too.
 */
export default function Modal({ title, onClose, children }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Locks page scrolling, keeping the scrollbar's width so the page doesn't shift.
  useEffect(() => {
    const root = document.documentElement;
    const previous = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
    const scrollbarWidth = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (scrollbarWidth > 0) root.style.paddingRight = `${scrollbarWidth}px`;
    return () => {
      root.style.overflow = previous.overflow;
      root.style.paddingRight = previous.paddingRight;
    };
  }, []);

  // Focus moves into the dialog and returns to the opener on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // Tab wraps between the dialog's first and last controls rather than reaching the page behind
  // the scrim.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div onClick={(event) => event.stopPropagation()} onKeyDown={handleKeyDown}>
      <div style={styles.scrim} onClick={onClose} aria-hidden="true" data-testid="modalScrim" />
      <div style={styles.frame}>
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={styles.dialog}>
          <div style={styles.header}>
            <h2 id={titleId} style={styles.title}>
              {title}
            </h2>
            <Clickable style={styles.close} hoverStyle={Style.buttons.iconHover} onClick={onClose} aria-label="Close">
              <CloseIcon size={16} aria-hidden="true" />
            </Clickable>
          </div>
          <div style={styles.body}>{children}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
