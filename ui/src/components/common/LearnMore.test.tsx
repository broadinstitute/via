import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LearnMore from "./LearnMore";

const CONTENTS = <p>Why the figures are missing.</p>;

describe("LearnMore", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens its explanation in a dialog, and closes on the close button, Escape and the scrim", () => {
    render(<LearnMore title="About this" learnMoreContents={CONTENTS} />);
    const trigger = screen.getByRole("button", { name: "Learn more" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // A real click focuses the button; fireEvent doesn't.
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "About this" });
    expect(dialog).toHaveTextContent("Why the figures are missing.");
    expect(dialog).toHaveFocus();
    // No contact form unless one is asked for.
    expect(within(dialog).queryByRole("form")).not.toBeInTheDocument();
    // The page behind can't scroll while it's open.
    expect(document.documentElement.style.overflow).toBe("hidden");

    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe("");

    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByTestId("modalScrim"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps clicks and keys inside from reaching what surrounds the link", () => {
    const onRowClick = vi.fn();
    const onRowKey = vi.fn();
    render(
      <div onClick={onRowClick} onKeyDown={onRowKey}>
        <LearnMore title="About this" label="Why?" learnMoreContents={CONTENTS} />
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Why?" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog);
    fireEvent.keyDown(dialog, { key: "ArrowDown" });

    expect(onRowClick).not.toHaveBeenCalled();
    expect(onRowKey).not.toHaveBeenCalled();
  });

  it("keeps Tab inside the dialog", () => {
    render(
      <LearnMore
        title="About this"
        learnMoreContents={CONTENTS}
        contactUs={{ contactEmail: "help@example.org" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Learn more" }));
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "Close" });
    const send = within(dialog).getByRole("button", { name: "Continue" });

    send.focus();
    fireEvent.keyDown(send, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(send).toHaveFocus();
  });

  it("sends the contact form as an email the user's mail app opens, starting from the default subject", () => {
    const location = { href: "" };
    vi.stubGlobal("location", location);
    render(
      <LearnMore
        title="About this"
        learnMoreContents={CONTENTS}
        contactUs={{ contactEmail: "help@example.org", defaultMessageTitle: "VIA: a question" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Learn more" }));
    const form = screen.getByRole("form", { name: "Contact us" });
    expect(form).toHaveTextContent("Clicking 'Continue' will open your email app, with your drafted email addressed to help@example.org.");

    const subject = within(form).getByLabelText("Subject");
    expect(subject).toHaveValue("VIA: a question");
    fireEvent.change(subject, { target: { value: "VIA: a better question " } });
    fireEvent.change(within(form).getByLabelText("Message"), { target: { value: "First line\nSecond line" } });
    fireEvent.click(within(form).getByRole("button", { name: "Continue" }));

    const url = new URL(location.href);
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe("help@example.org");
    expect(url.searchParams.get("subject")).toBe("VIA: a better question");
    expect(url.searchParams.get("body")).toBe("First line\r\nSecond line");
  });

  it("starts with an empty subject when there's no default", () => {
    render(<LearnMore title="About this" learnMoreContents={CONTENTS} contactUs={{ contactEmail: "help@example.org" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Learn more" }));
    expect(screen.getByLabelText("Subject")).toHaveValue("");
  });
});
