// Stand-in for the "cloudflare:workers" module, so the real MatchRoom class
// runs under node's test runner.
export class DurableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
}
