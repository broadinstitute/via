import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import colors from "../../libs/colors";
import PlofBadge from "./PlofBadge";

describe("PlofBadge", () => {
  afterEach(cleanup);

  it("shows the call, firmer for high confidence", () => {
    const { unmount } = render(<PlofBadge call="HC" filters={[]} flags={[]} />);
    expect(screen.getByText("HC").parentElement).toHaveStyle({ color: colors.textPrimary, fontWeight: 700 });
    unmount();

    render(<PlofBadge call="LC" filters={["END_TRUNC"]} flags={[]} />);
    expect(screen.getByText("LC").parentElement).toHaveStyle({ color: colors.textSecondary, fontWeight: 600 });
  });

  it("explains the call in the app's tooltip on focus, and to screen readers", async () => {
    render(<PlofBadge call="LC" filters={["END_TRUNC"]} flags={["SINGLE_EXON"]} />);
    const badge = screen.getByLabelText(/^Low-confidence loss of function \(LOFTEE\) Why low confidence:/);
    // The app's tooltip, not the browser's.
    expect(badge).toHaveAttribute("title", "");
    expect(badge).toHaveAttribute("tabindex", "0");

    fireEvent.focus(badge);
    const bubble = await screen.findByTestId("infoTooltip");
    expect(bubble).toHaveTextContent(/falls in the last filter_position of the transcript/);
    expect(bubble).toHaveTextContent(/falls in a single exon transcript/);
  });

  it("shows the tooltip anywhere over its table cell when asked, and hides it on leaving the cell", async () => {
    render(
      <table>
        <tbody>
          <tr>
            <td data-testid="cell">
              <PlofBadge call="LC" filters={["END_TRUNC"]} flags={[]} hoverCell />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    const cell = screen.getByTestId("cell");

    fireEvent.mouseEnter(cell);
    expect(await screen.findByTestId("infoTooltip")).toHaveTextContent(/falls in the last filter_position of the transcript/);

    fireEvent.mouseLeave(cell);
    expect(screen.queryByTestId("infoTooltip")).not.toBeInTheDocument();
  });
});
