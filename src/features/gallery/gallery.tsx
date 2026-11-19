import { useState } from "react";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from "../../components/alert-dialog";
import { Button } from "../../components/button";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from "../../components/carousel";
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from "../../components/combobox";
import CostumeHeading from "../../components/costume-heading";
import { DatePicker, DatePickerContent, DatePickerHint, DatePickerInput, DatePickerTrigger } from "../../components/date-picker";
import { Dialog, DialogBackdrop, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../../components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/field";
import FrightDial from "../../components/fright-dial";
import { Input } from "../../components/input";
import { Listbox, ListboxItem } from "../../components/listbox";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "../../components/number-input";
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack, ProgressValue } from "../../components/progress";
import RakedText from "../../components/raked-text";
import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "../../components/select";
import SoundToggle from "../../components/sound-toggle";
import Tally from "../../components/tally";
import { Tabs, TabsList, TabsPanel, TabsTab } from "../../components/tabs";
import { toast } from "../../components/toast";
import { useSound } from "../../sound/use-sound";
import type { SoundCue } from "../../sound/sound-state";
import { useFrightView } from "../../theme/fright";
import "./gallery.css";

const CUES: ReadonlyArray<{ cue: SoundCue; plain: string }> = [
  { cue: "door-knock", plain: "Search complete" },
  { cue: "key-jingle", plain: "Room selected" },
  { cue: "pen-scratch", plain: "Ledger field valid" },
];

const PLACES = ["Lisbon", "Lima", "Lyon"];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section data-slot="gallery-section" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function State({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <div data-slot="gallery-state">
      {children}
      <span data-slot="gallery-caption">{caption}</span>
    </div>
  );
}

function ButtonStates() {
  return (
    <Section title="Buttons">
      <div data-slot="gallery-row">
        <State caption="Default">
          <Button>Search hotels</Button>
        </State>
        <State caption="Hover">
          <Button data-preview="hover">Search hotels</Button>
        </State>
        <State caption="Focus">
          <Button data-preview="focus">Search hotels</Button>
        </State>
        <State caption="Primary">
          <Button variant="primary">Pay now</Button>
        </State>
        <State caption="Pending (press it)">
          <Button onClick={() => new Promise<void>((resolve) => setTimeout(resolve, 3000))} pendingAnnouncement="Working">
            Reserve
          </Button>
        </State>
        <State caption="Disabled">
          <Button disabled>Reserve</Button>
        </State>
      </div>
    </Section>
  );
}

function FieldStates() {
  return (
    <Section title="Fields">
      <div data-slot="gallery-row">
        <State caption="Default">
          <Field>
            <FieldLabel>Email address</FieldLabel>
            <Input type="email" placeholder="name@example.com" />
            <FieldDescription>The confirmation goes here.</FieldDescription>
          </Field>
        </State>
        <State caption="Focus">
          <Field>
            <FieldLabel>Place</FieldLabel>
            <Input data-preview="focus" defaultValue="Lisbon" />
          </Field>
        </State>
        <State caption="Invalid">
          <Field invalid>
            <FieldLabel>Email address</FieldLabel>
            <Input type="email" defaultValue="name" />
            <FieldError match>Email address - enter an address like name@example.com.</FieldError>
          </Field>
        </State>
        <State caption="Disabled">
          <Field disabled>
            <FieldLabel>Phone</FieldLabel>
            <Input defaultValue="Not needed" />
          </Field>
        </State>
        <State caption="Number input">
          <Field>
            <FieldLabel>Guests</FieldLabel>
            <NumberInput defaultValue={2} min={1} max={8}>
              <NumberInputGroup>
                <NumberInputDecrement aria-label="Fewer guests">-</NumberInputDecrement>
                <NumberInputControl />
                <NumberInputIncrement aria-label="More guests">+</NumberInputIncrement>
              </NumberInputGroup>
            </NumberInput>
          </Field>
        </State>
      </div>
    </Section>
  );
}

function PopupStates() {
  return (
    <Section title="Select, listbox, combobox and date picker">
      <div data-slot="gallery-row">
        <State caption="Select, closed">
          <Select placeholder="Any rating">
            <SelectLabel>Rating</SelectLabel>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="3">3 and up</SelectItem>
              <SelectItem value="4">4 and up</SelectItem>
            </SelectContent>
          </Select>
        </State>
        <State caption="Select, open">
          <Select placeholder="Any breakfast" defaultOpen>
            <SelectLabel>Breakfast</SelectLabel>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any</SelectItem>
              <SelectItem value="included">Included</SelectItem>
            </SelectContent>
          </Select>
        </State>
        <State caption="Listbox">
          <Listbox aria-label="Sort by" defaultValue="price">
            <ListboxItem value="price">Price</ListboxItem>
            <ListboxItem value="rating">Rating</ListboxItem>
          </Listbox>
        </State>
        <State caption="Combobox">
          <Combobox>
            <ComboboxLabel>Place</ComboboxLabel>
            <ComboboxInput placeholder="Where to" />
            <ComboboxContent>
              <ComboboxList>
                {PLACES.map((place) => (
                  <ComboboxItem key={place} value={place.toLowerCase()}>
                    {place}
                  </ComboboxItem>
                ))}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </State>
        <State caption="Date picker">
          <DatePicker defaultValue="2026-12-10">
            <DatePickerInput aria-label="Check-in" />
            <DatePickerTrigger>Choose date</DatePickerTrigger>
            <DatePickerHint />
            <DatePickerContent />
          </DatePicker>
        </State>
      </div>
    </Section>
  );
}

function DialogStates() {
  return (
    <Section title="Dialogs">
      <div data-slot="gallery-row">
        <State caption="Dialog, open inline">
          <div data-slot="gallery-frame">
            <Dialog modal="trap-focus" closeOnOutsidePress={false} defaultOpen>
              <DialogTrigger>View photograph</DialogTrigger>
              <DialogBackdrop />
              <DialogContent inline>
                <DialogTitle>Photograph</DialogTitle>
                <DialogDescription>The whole photograph, ungraded.</DialogDescription>
              </DialogContent>
            </Dialog>
          </div>
        </State>
        <State caption="Alert dialog">
          <AlertDialog>
            <AlertDialogTrigger>Cancel booking</AlertDialogTrigger>
            <AlertDialogBackdrop />
            <AlertDialogContent>
              <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
              <AlertDialogDescription>Free cancellation until 12 Dec, 23:59.</AlertDialogDescription>
              <AlertDialogClose>Keep booking</AlertDialogClose>
              <AlertDialogClose value="confirm">Cancel booking</AlertDialogClose>
            </AlertDialogContent>
          </AlertDialog>
        </State>
      </div>
    </Section>
  );
}

function PanelStates() {
  const [progress, setProgress] = useState(40);
  return (
    <Section title="Tabs, carousel, toast and progress">
      <div data-slot="gallery-row">
        <State caption="Tabs">
          <Tabs defaultValue="rooms">
            <TabsList aria-label="Hotel">
              <TabsTab value="rooms">Rooms</TabsTab>
              <TabsTab value="photos">Photos</TabsTab>
              <TabsTab value="policy" disabled>
                Policy
              </TabsTab>
            </TabsList>
            <TabsPanel value="rooms">Rooms are listed here.</TabsPanel>
            <TabsPanel value="photos">Photographs are listed here.</TabsPanel>
          </Tabs>
        </State>
        <State caption="Carousel">
          <Carousel aria-label="Photographs">
            <CarouselViewport>
              <CarouselContent>
                <CarouselItem>First photograph</CarouselItem>
                <CarouselItem>Second photograph</CarouselItem>
              </CarouselContent>
            </CarouselViewport>
            <div data-slot="gallery-row">
              <CarouselPrevious>Previous photograph</CarouselPrevious>
              <CarouselNext>Next photograph</CarouselNext>
            </div>
          </Carousel>
        </State>
        <State caption="Toast">
          <Button onClick={() => toast("Price changed", { description: "The total is now 412." })}>Show notice</Button>
        </State>
        <State caption="Progress">
          <Progress value={progress}>
            <ProgressLabel>Search progress</ProgressLabel>
            <ProgressValue />
            <ProgressTrack>
              <ProgressIndicator />
            </ProgressTrack>
          </Progress>
          <Button onClick={() => setProgress((p) => (p >= 100 ? 0 : p + 20))}>Advance progress</Button>
        </State>
      </div>
    </Section>
  );
}

function HeaderControls() {
  const { play } = useSound();
  return (
    <Section title="Fright dial, sound and cues">
      <div data-slot="gallery-row">
        <State caption="Fright dial">
          <FrightDial />
        </State>
        <State caption="Sound control">
          <SoundToggle />
        </State>
        {CUES.map(({ cue, plain }) => (
          <State key={cue} caption={cue}>
            <Button onClick={() => play(cue)}>Play: {plain}</Button>
          </State>
        ))}
      </div>
      <CostumeHeading costume="Skeletons in the closet" plain="Taxes and fees" />
    </Section>
  );
}

const RAKED: ReadonlyArray<{ caption: string; text: string; chosen?: boolean; struck?: boolean }> = [
  { caption: "A word", text: "Lisbon" },
  { caption: "A date", text: "12 DEC" },
  { caption: "A total", text: "412" },
  { caption: "A chosen mark", text: "412", chosen: true },
  { caption: "A struck mark", text: "412", struck: true },
  { caption: "An accent", text: "São" },
  { caption: "An unsupported character", text: "A~B" },
  { caption: "Nothing drawable", text: "日本" },
  { caption: "Partly drawable", text: "€412" },
  { caption: "Over 12 characters", text: "Villa Santa Maria" },
];

const TALLIES = [1, 2, 5, 20, 21];

function RakedSection() {
  return (
    <Section title="Raked marks">
      <ul data-slot="gallery-wood" aria-label="Raked values">
        {RAKED.map(({ caption, text, chosen, struck }) => (
          <li key={caption}>
            <span data-slot="gallery-caption">{caption}</span>
            <RakedText text={text} height={56} chosen={chosen} struck={struck} />
          </li>
        ))}
        {TALLIES.map((count) => (
          <li key={`tally-${count}`}>
            <span data-slot="gallery-caption">Tally of {count}</span>
            <Tally count={count} height={56} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

function FlagReadout() {
  const { presentation, scenery, motion } = useFrightView();
  return (
    <Section title="Flags">
      <dl data-slot="gallery-flags" data-testid="flags">
        <dt>Presentation</dt>
        <dd data-flag="presentation">{presentation}</dd>
        <dt>Scenery</dt>
        <dd data-flag="scenery">{scenery}</dd>
        <dt>Motion</dt>
        <dd data-flag="motion">{motion}</dd>
      </dl>
    </Section>
  );
}

export default function Gallery() {
  useRouteAnnouncer("Gallery");
  return (
    <div data-slot="gallery">
      <meta name="robots" content="noindex" />
      <h1 tabIndex={-1}>Gallery</h1>
      <ButtonStates />
      <FieldStates />
      <PopupStates />
      <DialogStates />
      <PanelStates />
      <HeaderControls />
      <RakedSection />
      <FlagReadout />
    </div>
  );
}
