import { useEffect, useReducer, useRef } from "react";
import { Button } from "../../components/button";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "../../components/tabs";
import { formatMoney, WHOLE } from "../../../shared/money";
import { plateFrom, sleepsText, tabsCopy } from "./copy";
import { plateLabel } from "./room-groups";
import type { RoomTabsProps } from "./types";
import "./room-plates.css";

const houseName = `${tabsCopy.house.name}, ${tabsCopy.house.from}`;

/**
 * The house and its rooms: one brass plate per tab, nailed across the top of the door, the House_Tab first
 * (R05.3.10). Each room plate names its group, its occupancy when known and its lowest Selectable total, or
 * "no bookable rate" (R05.3.11). Nothing on a plate is a number the data lacks. "Show more rooms" adds the
 * next run of plates and moves focus to the first plate it added (R05.3.8).
 */
export default function RoomTabs({ visibleGroups, tab, onTab, hasMoreRooms, onShowMoreRooms, house, panel }: RoomTabsProps) {
  const platesRef = useRef<HTMLDivElement>(null);
  // The plates shown when "Show more rooms" was pressed. Used once, by the commit of that press: only a
  // reveal that kept them and added more moves focus, to the first added plate.
  const revealFrom = useRef<string[] | null>(null);
  // A press always commits, even when the page reveals nothing, so the pending reveal is always consumed.
  const [, pressed] = useReducer((n: number) => n + 1, 0);

  // No dependencies on purpose: the pending reveal is consumed by the very next commit, changed or not.
  useEffect(() => {
    const before = revealFrom.current;
    if (before === null) return;
    revealFrom.current = null;
    const now = visibleGroups.map((g) => g.key);
    if (now.length <= before.length || before.some((key, i) => now[i] !== key)) return;
    // Tab 0 is the house, so the first added room plate is tab before.length + 1.
    platesRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[before.length + 1]?.focus();
  });

  // A tab whose group a reload removed falls back to the house, so a plate and a panel are always shown.
  const current = tab === tabsCopy.houseValue || visibleGroups.some((g) => g.key === tab) ? tab : tabsCopy.houseValue;

  return (
    <Tabs
      value={current}
      onValueChange={(value: string | null) => {
        if (value !== null) onTab(value);
      }}
      activation="manual"
      data-part="door-tabs"
    >
      <div ref={platesRef} data-slot="room-plates">
        <TabsList aria-label={tabsCopy.name}>
          <TabsTab value={tabsCopy.houseValue} aria-label={houseName} data-part="plate">
            <span data-part="plate-name">{tabsCopy.house.name}</span>{" "}
            <span data-part="plate-from">{tabsCopy.house.from}</span>
          </TabsTab>
          {visibleGroups.map((group) => (
            // The spaces keep the visible words apart, so the label (with commas) contains them (WCAG 2.5.3).
            <TabsTab key={group.key} value={group.key} aria-label={plateLabel(group)} data-part="plate">
              <span data-part="plate-name">{group.name}</span>{" "}
              {group.occupancy !== null && (
                <>
                  <span data-part="plate-occ">{sleepsText(group.occupancy)}</span>{" "}
                </>
              )}
              <span data-part="plate-from">
                {group.fromTotal === null ? tabsCopy.noBookableRate : plateFrom(formatMoney(group.fromTotal, WHOLE))}
              </span>
            </TabsTab>
          ))}
          <TabsIndicator />
        </TabsList>
        {hasMoreRooms && (
          <Button
            data-part="more-rooms"
            onClick={() => {
              revealFrom.current = visibleGroups.map((g) => g.key);
              pressed();
              onShowMoreRooms();
            }}
          >
            {tabsCopy.showMoreRooms}
          </Button>
        )}
      </div>
      <TabsPanel value={tabsCopy.houseValue} data-part="door-panel">
        {house}
      </TabsPanel>
      {visibleGroups.map((group) => (
        <TabsPanel key={group.key} value={group.key} data-part="door-panel">
          {panel(group)}
        </TabsPanel>
      ))}
    </Tabs>
  );
}
