import { useId, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import colors, { alpha } from "../../libs/colors";
import { useFocus, useHover } from "../../libs/hooks";
import * as Style from "../../libs/style";
import { mailtoHref } from "../../utils/mailto";
import { ChevronRightIcon } from "../icons";
import Clickable from "./Clickable";
import Modal from "./Modal";

const styles = {
  // An inline text link, ending the sentence it follows in that sentence's own size, so it reads
  // as part of the explanation rather than a control beside it. The soft underline marks it as a
  // link at rest; it firms up on hover. The chevron says it opens something.
  trigger: {
    display: "inline",
    padding: 0,
    border: "none",
    background: "none",
    color: colors.textAccent,
    font: "inherit",
    fontStyle: "normal",
    fontWeight: 600,
    textDecoration: "underline",
    textDecorationColor: alpha(colors.textAccent, 0.35),
    textUnderlineOffset: 2,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  triggerHover: {
    textDecorationColor: colors.textAccent,
  },
  triggerIcon: {
    marginLeft: 2,
    verticalAlign: "-1px",
  },
  contact: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    marginTop: 20,
    paddingTop: 16,
    borderTop: `1px solid ${colors.border}`,
  },
  contactTitle: {
    ...Style.elements.eyebrow,
    margin: 0,
  },
  field: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: colors.textSecondary,
  },
  message: {
    minHeight: 96,
    resize: "vertical",
    lineHeight: 1.5,
  },
  actions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  hint: {
    ...Style.elements.fieldHint,
    margin: 0,
  },
} as const satisfies Record<string, CSSProperties>;

/** A way to write to someone about the topic, from inside its Learn more dialog. */
export interface ContactUs {
  /** Where the message goes. */
  contactEmail: string;
  /** The subject the form starts with; the user can change it. */
  defaultMessageTitle?: string;
}

/** What a Learn more dialog holds: the explanation, and optionally a contact form beneath it. */
export interface LearnMoreContent {
  learnMoreContents: ReactNode;
  contactUs?: ContactUs;
}

interface LearnMoreProps extends LearnMoreContent {
  /** The dialog's heading. */
  title: string;
  /** The link's text. */
  label?: string;
  style?: CSSProperties;
}

/**
 * A "Learn more" link that opens a dialog with a fuller explanation than fits where the link
 * sits, and optionally a contact form for following up. Clicks on the link don't reach the
 * element around it, so it works inside a clickable table row.
 */
export default function LearnMore({ title, label = "Learn more", style, learnMoreContents, contactUs }: LearnMoreProps) {
  const [open, setOpen] = useState(false);
  const { hovered, hoverProps } = useHover();

  return (
    <>
      <button
        type="button"
        style={{ ...styles.trigger, ...(hovered ? styles.triggerHover : undefined), ...style }}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-haspopup="dialog"
        {...hoverProps}
      >
        {label}
        <ChevronRightIcon size={11} style={styles.triggerIcon} aria-hidden="true" />
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          {learnMoreContents}
          {contactUs && <ContactForm {...contactUs} />}
        </Modal>
      )}
    </>
  );
}

/**
 * A subject and a message, sent by opening the user's mail app with both filled in: VIA has no
 * server-side mail, and this way the user sees exactly what goes out, from their own address.
 */
function ContactForm({ contactEmail, defaultMessageTitle = "" }: ContactUs) {
  const [subject, setSubject] = useState(defaultMessageTitle);
  const [message, setMessage] = useState("");
  const subjectFocus = useFocus();
  const messageFocus = useFocus();
  const headingId = useId();
  const subjectId = useId();
  const messageId = useId();

  const send = (event: FormEvent) => {
    event.preventDefault();
    window.location.href = mailtoHref(contactEmail, subject.trim(), message.trim());
  };

  return (
    <form style={styles.contact} onSubmit={send} aria-labelledby={headingId}>
      <h3 id={headingId} style={styles.contactTitle}>
        Contact us
      </h3>
      <div style={styles.field}>
        <label htmlFor={subjectId} style={styles.label}>
          Subject
        </label>
        <input
          id={subjectId}
          style={{ ...Style.inputs.text, ...(subjectFocus.focused ? Style.inputs.focused : undefined) }}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          {...subjectFocus.focusProps}
        />
      </div>
      <div style={styles.field}>
        <label htmlFor={messageId} style={styles.label}>
          Message
        </label>
        <textarea
          id={messageId}
          style={{ ...Style.inputs.text, ...styles.message, ...(messageFocus.focused ? Style.inputs.focused : undefined) }}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          {...messageFocus.focusProps}
        />
      </div>
      <div style={styles.actions}>
        <p style={styles.hint}>Clicking 'Continue' will open your email app, with your drafted email addressed to {contactEmail}.</p>
        <Clickable type="submit" style={Style.buttons.primary} hoverStyle={Style.buttons.primaryHover}>
          Continue
        </Clickable>
      </div>
    </form>
  );
}
