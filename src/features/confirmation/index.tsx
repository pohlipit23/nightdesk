import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { stayCopy } from "../../components/stay/stay-copy";
import { useFrightView } from "../../theme/fright";
import "../../components/stay/stay.css";

/**
 * `/confirmation/:stayId`: where the Deed of stay will be shown once a stay is confirmed (R07.10.4). Phase 1 takes no
 * payment and books nothing, so no stay can be confirmed and a real stay id shows only the not-found notice, the same
 * one the stay gate shows. Phase 2 reads the stay here (useStay), maps a `confirmed` stay to the props of
 * `DeedOfStay` (src/components/deed) and renders it; until then the Deed is shown only in /gallery, from invented data.
 */
export default function ConfirmationRoute() {
  const { presentation } = useFrightView();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${stayCopy.notFound.plain} - Night Desk`;
    heading.current?.focus();
  }, []);
  return (
    <div data-slot="stay-scene" data-presentation={presentation}>
      <section data-slot="stay-notice" data-kind="not-found">
        <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{stayCopy.notFound.costume}</span> <span data-slot="costume-plain">{stayCopy.notFound.plain}</span>
        </h1>
        <Link to="/" data-part="action">
          {stayCopy.notFound.action}
        </Link>
      </section>
    </div>
  );
}
