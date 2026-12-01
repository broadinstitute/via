import * as Style from "../../libs/style";

/**
 * No value for this cell: the variant isn't present in the source behind it. `data-not-available`
 * lets a table's legend tell whether any dash is on screen.
 */
export default function NotAvailable() {
  return (
    <span style={Style.elements.notAvailable} data-not-available>
      —
    </span>
  );
}
