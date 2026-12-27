/**
 * The error message with the database host, user and password replaced by "***".
 * Connection errors (for example "getaddrinfo ENOTFOUND <host>") can include parts of
 * DATABASE_URL, which must never reach logs or the terminal.
 */
export function safeErrorMessage(err: unknown, connectionString = process.env.DATABASE_URL): string {
  let message = err instanceof Error ? err.message : String(err);
  if (!connectionString) return message;

  const secrets = [connectionString];
  try {
    const url = new URL(connectionString);
    secrets.push(url.hostname, url.username, url.password, decodeURIComponent(url.password));
  } catch {
    // Not a parsable URL: the full string is still redacted.
  }
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("***");
  }
  return message;
}
