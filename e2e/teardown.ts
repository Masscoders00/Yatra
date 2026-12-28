/** Drops the temporary schema before the servers are stopped. */
export default async function teardown() {
  await fetch('http://127.0.0.1:4101/shutdown').catch(() => undefined);
}
