import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LibrarySaveControl } from "./library-save-control";

describe("LibrarySaveControl", () => {
  it("renders a sign-in link for anonymous readers", () => {
    const html = renderToStaticMarkup(
      <LibrarySaveControl
        kind="article"
        id="a1"
        signedIn={false}
        signInNext="/articles/a1"
      />,
    );
    expect(html).toContain("Sign in to save");
    expect(html).toContain('href="/login?next=%2Farticles%2Fa1"');
  });

  it("does not claim a saved state before the library is read", () => {
    const html = renderToStaticMarkup(
      <LibrarySaveControl
        kind="story"
        id="s1"
        signedIn
        signInNext="/stories/s1"
      />,
    );
    expect(html).toContain("Checking");
    expect(html).toContain("disabled");
    expect(html).not.toContain("Saved");
  });
});
