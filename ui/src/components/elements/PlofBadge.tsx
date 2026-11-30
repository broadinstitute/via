import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import colors from "../../libs/colors";
import * as Style from "../../libs/style";
import { plofTooltip, type PlofCall } from "../../utils/loftee";
import { useTooltip } from "../common/useTooltip";

const styles = {
  badge: {
    display: "inline-block",
    width: 28,
    textAlign: "center",
    padding: "0 4px",
    border: `1px solid ${colors.borderStrong}`,
    borderRadius: 4,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: 600,
    outline: "none",
  },
  high: {
    borderColor: colors.textPrimary,
    color: colors.textPrimary,
    fontWeight: 700,
  },
} as const satisfies Record<string, CSSProperties>;

interface PlofBadgeProps {
  call: PlofCall;
  /** LOFTEE's filter codes: why the call is low confidence. */
  filters: string[];
  /** LOFTEE's flag codes: caveats that don't change the call. */
  flags: string[];
  /**
   * Show the tooltip while the pointer is anywhere over the table cell holding the badge, not only
   * over the badge itself. Keyboard focus and clicks still belong to the badge.
   */
  hoverCell?: boolean;
}

/**
 * LOFTEE's call as a small square badge, with the app's tooltip explaining it on hover or focus:
 * why a call is low confidence, and any caveats on it.
 */
export default function PlofBadge({ call, filters, flags, hoverCell = false }: PlofBadgeProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const text = plofTooltip(call, filters, flags);
  const tooltip = useTooltip(ref, text, "left");
  const { onMouseEnter, onMouseLeave, ...badgeProps } = tooltip.anchorProps;

  // The hover handlers read the tooltip's current state, so the cell's listeners call whichever
  // pair this render made, rather than being re-added on every render.
  const hoverHandlers = useRef({ onMouseEnter, onMouseLeave });
  useLayoutEffect(() => {
    hoverHandlers.current = { onMouseEnter, onMouseLeave };
  });
  useEffect(() => {
    const cell = hoverCell ? ref.current?.closest("td") : null;
    if (!cell) return;
    const enter = () => hoverHandlers.current.onMouseEnter();
    const leave = () => hoverHandlers.current.onMouseLeave();
    cell.addEventListener("mouseenter", enter);
    cell.addEventListener("mouseleave", leave);
    return () => {
      cell.removeEventListener("mouseenter", enter);
      cell.removeEventListener("mouseleave", leave);
    };
  }, [hoverCell]);

  return (
    <span
      ref={ref}
      // Focusable so keyboard users get the same explanation the pointer does.
      tabIndex={0}
      // An empty title keeps a titled ancestor's native tooltip from showing on top of the app's.
      title=""
      aria-label={text.replace(/\n+/g, " ")}
      style={{
        ...styles.badge,
        ...(call === "HC" ? styles.high : undefined),
        ...(tooltip.keyboardFocused ? Style.elements.tooltipIconFocusRing : undefined),
      }}
      {...(hoverCell ? badgeProps : tooltip.anchorProps)}
    >
      <span aria-hidden="true">{call}</span>
      {tooltip.bubble}
    </span>
  );
}
