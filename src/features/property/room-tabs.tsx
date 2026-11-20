import { useEffect, useRef } from "react";
import { Button } from "../../components/button";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "../../components/tabs";
import { formatMoney } from "../../../shared/money";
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
  const focusFrom = useRef<number | null>(null);

  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || visibleGroups.length <= from) return;
    focusFrom.current = null;
    // Tab 0 is the house, so the first added room plate is tab from + 1.
    platesRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[from + 1]?.focus();
  }, [visibleGroups.length]);

  return (
    <Tabs
      value={tab}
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
                {group.fromTotal === null ? tabsCopy.noBookableRate : plateFrom(formatMoney(group.fromTotal))}
              </span>
            </TabsTab>
          ))}
          <TabsIndicator />
        </TabsList>
        {hasMoreRooms && (
          <Button
            data-part="more-rooms"
            onClick={() => {
              focusFrom.current = visibleGroups.length;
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
