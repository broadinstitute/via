import { useRef } from "react";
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
    cursor: "help",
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
}

/**
 * LOFTEE's call as a small square badge, with the app's tooltip explaining it on hover or focus:
 * why a call is low confidence, and any caveats on it.
 */
export default function PlofBadge({ call, filters, flags }: PlofBadgeProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const text = plofTooltip(call, filters, flags);
  const tooltip = useTooltip(ref, text, "left");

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
      {...tooltip.anchorProps}
    >
      <span aria-hidden="true">{call}</span>
      {tooltip.bubble}
    </span>
  );
}
