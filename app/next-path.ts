// Where to go after logging in. A protected page sends a visitor to /login?next=/profile
// (specs/profile.md 3); after login they return there. Only our own pages are allowed,
// so a link like /login?next=https://evil.example cannot send a user to another site.

/** The pages a visitor can be sent back to. */
const RETURN_PAGES: readonly string[] = ["/chat", "/profile"];

/** `next` from the login URL if it is one of RETURN_PAGES; otherwise null. */
export function safeNextPath(next: string | string[] | undefined): string | null {
  return typeof next === "string" && RETURN_PAGES.includes(next) ? next : null;
}
