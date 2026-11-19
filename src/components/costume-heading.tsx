import type { ReactNode } from "react";
import "./header-controls.css";

export interface CostumeHeadingProps {
  costume: ReactNode;
  plain: ReactNode;
  level?: 1 | 2 | 3 | 4;
}

export default function CostumeHeading({ costume, plain, level = 2 }: CostumeHeadingProps) {
  const Tag = `h${level}` as const;
  return (
    <Tag data-slot="costume-heading">
      <span data-slot="costume-name">{costume}</span>
      <span data-slot="costume-plain">{plain}</span>
    </Tag>
  );
}
