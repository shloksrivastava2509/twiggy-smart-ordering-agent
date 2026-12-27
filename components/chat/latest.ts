/**
 * Numbers requests so only the newest one's answer is used: a slow, older answer that
 * arrives after a newer one is dropped.
 */
export class Latest {
  private count = 0;

  /** Call as a request starts. The function it returns says whether that request is still the newest. */
  start(): () => boolean {
    this.count += 1;
    const mine = this.count;
    return () => mine === this.count;
  }
}
