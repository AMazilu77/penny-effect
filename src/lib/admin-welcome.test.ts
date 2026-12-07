import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME_HELP, helpItems, welcomeContent, welcomeEmailHtml, welcomeEmailText, welcomeHelpForm, type WelcomeInput } from "@/lib/admin-welcome";

const input: WelcomeInput = {
  role: "ADMIN",
  recipientName: "Sam Rivera",
  siteUrl: "https://penny.example",
  contactEmail: "owner@penny.example",
  contactName: "Alex",
  helpText: DEFAULT_WELCOME_HELP,
};

describe("welcomeContent", () => {
  it("covers what's expected, what admins can and can't do, current needs, links and a contact", () => {
    const text = welcomeEmailText(welcomeContent(input));
    expect(text).toContain("Hi Sam,");
    expect(text).toMatch(/Accuracy over speed/);
    expect(text).toMatch(/checked its EIN and that it's a real, active nonprofit/);
    expect(text).toMatch(/image and news guidelines/);
    expect(text).toMatch(/leave it unverified and ask me/);
    expect(text).toMatch(/Add organizations/);
    expect(text).toMatch(/Verify organizations/);
    expect(text).toMatch(/Post news, edit it, and unpublish it/);
    expect(text).toMatch(/Manage regions/);
    expect(text).toMatch(/WHAT YOU CAN'T DO\n- Change anyone's role\n- Delete things permanently/);
    expect(text).toMatch(/WHERE WE NEED HELP RIGHT NOW\n- Adding organizations/);
    expect(text).toContain("https://penny.example/admin\n");
    expect(text).toContain("https://penny.example/admin/guide/verify");
    expect(text).toContain("https://penny.example/admin/guide/images");
    expect(text).toContain("owner@penny.example, or just reply to this email");
    expect(text).toContain("Thanks again, Alex");
  });

  it("tells an OWNER what they can also do, instead of what they can't", () => {
    const c = welcomeContent({ ...input, role: "OWNER" });
    expect(c.subject).toMatch(/owner/);
    const titles = c.sections.map((s) => s.title);
    expect(titles).toContain("As an owner, you can also");
    expect(titles).not.toContain("What you can't do");
  });

  it("in the site, links are relative and there's no 'reply to this email'", () => {
    const c = welcomeContent({ ...input, siteUrl: "" });
    expect(c.links[0].href).toBe("/admin");
    expect(c.contact).not.toMatch(/reply/);
  });

  it("without a contact email, points to whoever added them", () => {
    expect(welcomeContent({ ...input, contactEmail: null }).contact).toMatch(/person who added you/);
  });

  it("never says 'the The Penny Effect'", () => {
    for (const role of ["ADMIN", "OWNER"] as const) {
      const text = welcomeEmailText(welcomeContent({ ...input, role, contactName: null }));
      expect(text).not.toMatch(/the The/i);
      expect(welcomeContent({ ...input, role }).subject).not.toMatch(/the The/i);
    }
  });

  it("leaves out the needs section when the owner's list is empty", () => {
    expect(welcomeContent({ ...input, helpText: "  \n " }).sections.map((s) => s.title)).not.toContain("Where we need help right now");
  });
});

describe("helpItems / welcomeHelpForm", () => {
  it("one item per line, bullets and blanks removed, capped", () => {
    expect(helpItems("- One\n\n• Two\r\n* Three\n")).toEqual(["One", "Two", "Three"]);
    expect(helpItems(Array.from({ length: 15 }, (_, i) => `item ${i}`).join("\n"))).toHaveLength(10);
  });

  it("the form needs some text and caps its length", () => {
    expect(welcomeHelpForm.safeParse({ help: "  " }).success).toBe(false);
    expect(welcomeHelpForm.safeParse({ help: "x".repeat(1501) }).success).toBe(false);
    expect(welcomeHelpForm.parse({ help: " a\r\nb " })).toEqual({ help: "a\nb" });
  });
});

describe("welcomeEmailHtml", () => {
  it("escapes everything an OWNER or a user can type", () => {
    const html = welcomeEmailHtml(welcomeContent({ ...input, recipientName: "<img src=x onerror=alert(1)>", helpText: "<script>alert(1)</script> & more" }));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more");
    expect(html).toContain('href="https://penny.example/admin/guide/verify"');
  });
});
