export default function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section data-slot="gallery-section" aria-label={title} id={id}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
