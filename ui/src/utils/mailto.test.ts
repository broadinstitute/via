import { describe, expect, it } from "vitest";
import { mailtoHref } from "./mailto";

describe("mailtoHref", () => {
  it("addresses the message and encodes its subject and body, with CRLF line breaks", () => {
    const url = new URL(mailtoHref("help@example.org", "VIA: chrY & more", "Line one\nLine two"));

    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe("help@example.org");
    expect(url.searchParams.get("subject")).toBe("VIA: chrY & more");
    expect(url.searchParams.get("body")).toBe("Line one\r\nLine two");
  });

  it("leaves the body out when there isn't one", () => {
    expect(mailtoHref("help@example.org", "Hello")).toBe("mailto:help@example.org?subject=Hello");
  });
});
