import { describe, expect, it } from "vitest";
import {
  cleanDisplayText,
  cleanPermittedExcerpt,
  decodeHtmlEntities,
} from "@/modules/articles/text";

describe("decodeHtmlEntities", () => {
  it("decodes numeric decimal and hexadecimal references", () => {
    expect(decodeHtmlEntities("Sara&#8217;s verdict")).toBe("Sara’s verdict");
    expect(decodeHtmlEntities("Peso &#x2014; P63")).toBe("Peso — P63");
  });

  it("decodes common named references", () => {
    expect(decodeHtmlEntities("Labor &amp; Trade")).toBe("Labor & Trade");
    expect(decodeHtmlEntities("&quot;Convicted!&quot;")).toBe('"Convicted!"');
  });

  it("preserves unknown references and invalid code points", () => {
    expect(decodeHtmlEntities("&unknown; &#0; &#x110000;")).toBe(
      "&unknown; &#0; &#x110000;",
    );
  });
});

describe("cleanDisplayText", () => {
  it("removes markup and collapses whitespace", () => {
    expect(cleanDisplayText("<p>Hello   <b>world</b></p>")).toBe("Hello world");
  });

  it("decodes references after removing markup", () => {
    expect(cleanDisplayText("<p>Sara&#8217;s &#8212; verdict</p>")).toBe(
      "Sara’s — verdict",
    );
  });

  it("returns an empty string for markup-only input", () => {
    expect(cleanDisplayText("<br />")).toBe("");
  });
});

describe("cleanPermittedExcerpt", () => {
  it("drops paywall placeholders and keeps real excerpts", () => {
    expect(cleanPermittedExcerpt("ONLY AVAILABLE IN PAID PLANS")).toBeNull();
    expect(cleanPermittedExcerpt("  ")).toBeNull();
    expect(cleanPermittedExcerpt(null)).toBeNull();
    expect(
      cleanPermittedExcerpt("<p>Riders asked for a written directive.</p>"),
    ).toBe("Riders asked for a written directive.");
  });

  it("removes feed boilerplate appended to excerpts", () => {
    expect(
      cleanPermittedExcerpt(
        "Riders asked for a written directive. The post Delivery riders appeared first on Bulatlat .",
      ),
    ).toBe("Riders asked for a written directive.");
  });
});
