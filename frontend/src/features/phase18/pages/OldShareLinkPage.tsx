export const OLD_LINK_MESSAGE = "This old link format no longer works. Ask the sender for a new link.";

/**
 * /share/:token from before Phase 118. Those links only ever worked in the browser
 * that made them. This page reads nothing: not the token, not the Vault, not the database.
 */
export default function OldShareLinkPage() {
  return (
    <div className="standard-page">
      <section className="empty-state">
        <h1>{OLD_LINK_MESSAGE}</h1>
      </section>
    </div>
  );
}
