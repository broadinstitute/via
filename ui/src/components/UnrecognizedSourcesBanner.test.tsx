import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import UnrecognizedSourcesBanner from "./UnrecognizedSourcesBanner";

function stubSources(response: { ok: boolean; status?: number; json?: () => Promise<unknown> }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve({ status: 500, statusText: "", text: () => Promise.resolve(""), ...response })),
  );
}

describe("UnrecognizedSourcesBanner", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("names the VAT version, once, when sources that depend on it are unknown", async () => {
    stubSources({
      ok: true,
      json: () =>
        Promise.resolve([
          { name: "All of Us", version: "CDRv9", dependsOn: "cdr", dependsOnValue: "C1" },
          { name: "gnomAD", version: "unknown", dependsOn: "vat", dependsOnValue: "v9" },
          { name: "ClinVar", version: "unknown", dependsOn: "vat", dependsOnValue: "v9" },
          { name: "HPO", version: "2025-05-01" },
        ]),
    });
    render(<UnrecognizedSourcesBanner />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Unrecognized data.");
    expect(alert).toHaveTextContent("VIA doesn't recognize the VAT version (v9), so");
    expect(alert).not.toHaveTextContent("CDR");
    expect(alert).not.toHaveTextContent("gnomAD");
    expect(alert).toHaveTextContent("at your own risk");
    expect(alert).toHaveTextContent("contact support");
    const href = screen.getByRole("link", { name: "contact support" }).getAttribute("href")!;
    const url = new URL(href);
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe("workbench-support@verily.com");
    expect(url.searchParams.get("subject")).toBe("VIA: data source not found");
    // The VAT value once, though two sources depend on it; the recognized CDR isn't mentioned.
    expect(url.searchParams.get("body")).toBe("VIA doesn't recognize the following:\r\n\r\n- VAT version: v9");
  });

  it("names the CDR version when the CDR isn't recognized", async () => {
    stubSources({
      ok: true,
      json: () =>
        Promise.resolve([
          { name: "All of Us", version: "unknown", dependsOn: "cdr", dependsOnValue: "C9" },
          { name: "gnomAD", version: "v3.1.2", dependsOn: "vat", dependsOnValue: "v3" },
        ]),
    });
    render(<UnrecognizedSourcesBanner />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("VIA doesn't recognize the CDR version (C9), so");
    expect(alert).not.toHaveTextContent("VAT");
  });

  it("names both when neither the VAT nor the CDR is recognized", async () => {
    stubSources({
      ok: true,
      json: () =>
        Promise.resolve([
          { name: "All of Us", version: "unknown", dependsOn: "cdr", dependsOnValue: "C9" },
          { name: "gnomAD", version: "unknown", dependsOn: "vat", dependsOnValue: "v9" },
        ]),
    });
    render(<UnrecognizedSourcesBanner />);

    // In the order the sources are listed.
    expect(await screen.findByRole("alert")).toHaveTextContent("recognize the CDR version (C9) or the VAT version (v9), so");
    const body = new URL(screen.getByRole("link", { name: "contact support" }).getAttribute("href")!).searchParams.get("body");
    expect(body).toBe("VIA doesn't recognize the following:\r\n\r\n- CDR version: C9\r\n- VAT version: v9");
  });

  it("shows nothing when every version is recognized", async () => {
    stubSources({ ok: true, json: () => Promise.resolve([{ name: "gnomAD", version: "v3.1.2" }]) });
    render(<UnrecognizedSourcesBanner />);

    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/sources"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows nothing if the versions can't be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    stubSources({ ok: false, status: 503 });
    render(<UnrecognizedSourcesBanner />);

    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
