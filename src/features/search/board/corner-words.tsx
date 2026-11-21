// The sort set as corner words (R07.3.7): the chosen order written small in the corner of the Sort by cell, in
// type (never raked). Decoration beside the real Select, which keeps its own value and names; `aria-hidden`.

export interface CornerWordsProps {
  /** The order as it reads, for example "price low to high". */
  words: string;
}

export function CornerWords({ words }: CornerWordsProps) {
  return (
    <span data-slot="corner-words" aria-hidden="true">
      {words}
    </span>
  );
}

export default CornerWords;
