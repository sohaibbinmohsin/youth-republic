export function AuthRouteFallback() {
  return (
    <section className="route-centered" aria-busy="true" aria-label="Loading account page">
      <p className="p-8 text-center text-gray-500 font-['Jost']">Loading…</p>
    </section>
  );
}
