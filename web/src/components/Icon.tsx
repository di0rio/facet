/** A symbol from the sprite in index.html. Stroke icons follow currentColor. */
export function Icon({ id, className }: { id: string; className?: string }) {
  return (
    <svg className={className} aria-hidden="true">
      <use href={`#${id}`} />
    </svg>
  );
}
