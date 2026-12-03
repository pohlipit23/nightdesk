import { useEffect, useMemo, useState } from "react";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from "../../components/alert-dialog";
import { Button } from "../../components/button";
import { Carousel, CarouselContent, CarouselIndicator, CarouselIndicatorGroup, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport } from "../../components/carousel";
import DeedOfStay from "../../components/deed/deed-of-stay";
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from "../../components/combobox";
import CostumeHeading from "../../components/costume-heading";
import { DatePicker, DatePickerContent, DatePickerHint, DatePickerInput, DatePickerTrigger } from "../../components/date-picker";
import { Dialog, DialogBackdrop, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../../components/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/field";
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
import { deedEmail } from "../../../shared/email/deed-email";
import { useSound } from "../../sound/use-sound";
import type { SoundCue } from "../../sound/sound-state";
import { useFrightView } from "../../theme/fright";
import { BOOKED_DEMO, BOOKED_DEMO_URL } from "./booked-demo";
import EmailPreview from "./email-preview";
import { inertLinks } from "./preview-html";
import Section from "./gallery-section";
import LastFreeMinuteDemo from "./last-free-minute-demo";
import SessionStates from "./session-states";
import "./gallery.css";

const CUES: ReadonlyArray<{ cue: SoundCue; plain: string }> = [
  { cue: "door-knock", plain: "Search complete" },
  { cue: "key-jingle", plain: "Room selected" },
  { cue: "pen-scratch", plain: "Ledger field valid" },
  { cue: "hand-slap", plain: "Page turn" },
  { cue: "thumb-press", plain: "Signed" },
  { cue: "door-tap", plain: "A hotel answered" },
];

const PLACES = ["Lisbon", "Lima", "Lyon"];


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

function ControlStates() {
  return (
    <Section title="Controls: hover, focus, invalid and disabled">
      <div data-slot="gallery-row">
        <State caption="Number input, hover and focus">
          <Field>
            <FieldLabel>Guests</FieldLabel>
            <NumberInput defaultValue={2} min={1} max={8}>
              <NumberInputGroup>
                <NumberInputDecrement aria-label="Fewer guests" data-preview="hover">-</NumberInputDecrement>
                <NumberInputControl data-preview="focus" />
                <NumberInputIncrement aria-label="More guests" data-preview="focus">+</NumberInputIncrement>
              </NumberInputGroup>
            </NumberInput>
          </Field>
        </State>
        <State caption="Number input, invalid">
          <Field invalid>
            <FieldLabel>Guests</FieldLabel>
            <NumberInput defaultValue={2} min={1} max={8}>
              <NumberInputGroup>
                <NumberInputDecrement aria-label="Fewer guests, invalid example">-</NumberInputDecrement>
                <NumberInputControl />
                <NumberInputIncrement aria-label="More guests, invalid example">+</NumberInputIncrement>
              </NumberInputGroup>
            </NumberInput>
            <FieldError match>Guests - enter a number from 1 to 8.</FieldError>
          </Field>
        </State>
        <State caption="Number input, disabled">
          <Field disabled>
            <FieldLabel>Guests</FieldLabel>
            <NumberInput defaultValue={2} min={1} max={8}>
              <NumberInputGroup>
                <NumberInputDecrement aria-label="Fewer guests, disabled example">-</NumberInputDecrement>
                <NumberInputControl />
                <NumberInputIncrement aria-label="More guests, disabled example">+</NumberInputIncrement>
              </NumberInputGroup>
            </NumberInput>
          </Field>
        </State>
        <State caption="Select, focus">
          <Select placeholder="Any rating">
            <SelectLabel>Rating</SelectLabel>
            <SelectTrigger data-preview="focus">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="3">3 and up</SelectItem>
            </SelectContent>
          </Select>
        </State>
        <State caption="Select, invalid">
          <Field invalid>
            <Select placeholder="Any rating">
              <SelectLabel>Rating, invalid example</SelectLabel>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="3">3 and up</SelectItem>
              </SelectContent>
            </Select>
            <FieldError match>Rating - choose one.</FieldError>
          </Field>
        </State>
        <State caption="Select, disabled">
          <Select placeholder="Any rating" disabled>
            <SelectLabel>Rating, disabled example</SelectLabel>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="3">3 and up</SelectItem>
            </SelectContent>
          </Select>
        </State>
        <State caption="Combobox, focus">
          <Combobox>
            <ComboboxLabel>Place, focus example</ComboboxLabel>
            <ComboboxInput placeholder="Where to" data-preview="focus" />
            <ComboboxContent>
              <ComboboxList>
                <ComboboxItem value="lisbon">Lisbon</ComboboxItem>
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </State>
        <State caption="Combobox, invalid">
          <Field invalid>
            <Combobox>
              <ComboboxLabel>Place, invalid example</ComboboxLabel>
              <ComboboxInput placeholder="Where to" />
              <ComboboxContent>
                <ComboboxList>
                  <ComboboxItem value="lisbon">Lisbon</ComboboxItem>
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            <FieldError match>Place - choose one from the list.</FieldError>
          </Field>
        </State>
        <State caption="Combobox, disabled">
          <Combobox disabled>
            <ComboboxLabel>Place, disabled example</ComboboxLabel>
            <ComboboxInput placeholder="Where to" />
            <ComboboxContent>
              <ComboboxList>
                <ComboboxItem value="lisbon">Lisbon</ComboboxItem>
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </State>
        <State caption="Date picker, hover and focus">
          <DatePicker defaultValue="2026-12-10">
            <DatePickerInput aria-label="Check-in, focus example" data-preview="focus" />
            <DatePickerTrigger data-preview="hover">Choose date</DatePickerTrigger>
            <DatePickerContent />
          </DatePicker>
        </State>
        <State caption="Date picker, invalid">
          <Field invalid>
            <DatePicker defaultValue="2026-12-10">
              <DatePickerInput aria-label="Check-in, invalid example" />
              <DatePickerTrigger>Choose date</DatePickerTrigger>
              <DatePickerContent />
            </DatePicker>
            <FieldError match>Check-in - enter a date like 10 Dec 2026.</FieldError>
          </Field>
        </State>
        <State caption="Date picker, disabled">
          <DatePicker defaultValue="2026-12-10" disabled>
            <DatePickerInput aria-label="Check-in, disabled example" />
            <DatePickerTrigger>Choose date</DatePickerTrigger>
            <DatePickerContent />
          </DatePicker>
        </State>
        <State caption="Listbox, focus and disabled item">
          <Listbox aria-label="Sort by, states example" defaultValue="price">
            <ListboxItem value="price" data-preview="focus">Price</ListboxItem>
            <ListboxItem value="rating" disabled>Rating</ListboxItem>
          </Listbox>
        </State>
      </div>
    </Section>
  );
}

function PopupStates() {
  const openOnLoad = new URLSearchParams(window.location.search).get("open");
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
        <State caption="Combobox, open">
          <Combobox defaultOpen>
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
        <State caption="Date picker, open">
          {/* The date picker closes when focus leaves it, and the page moves focus to its heading, so it opens only when the URL asks and then stays open until its trigger closes it. */}
          <a href="/gallery?open=date-picker">Show the date picker open</a>
          <DatePicker defaultValue="2026-12-10" defaultOpen={openOnLoad === "date-picker"} dismissible={openOnLoad !== "date-picker"}>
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
  const openOnLoad = new URLSearchParams(window.location.search).get("open");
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
        <State caption="Alert dialog, open">
          {/* An alert dialog is always modal and makes the page inert, so it opens only when the URL asks and then stays open until its trigger closes it. */}
          <a href="/gallery?open=alert-dialog">Show the alert dialog open</a>
          <div data-slot="gallery-frame">
            <AlertDialog defaultOpen={openOnLoad === "alert-dialog"}>
              <AlertDialogTrigger>Cancel booking</AlertDialogTrigger>
              <AlertDialogBackdrop />
              <AlertDialogContent inline>
                <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
                <AlertDialogDescription>Free cancellation until 12 Dec, 23:59.</AlertDialogDescription>
                <AlertDialogClose>Keep booking</AlertDialogClose>
                <AlertDialogClose value="confirm">Cancel booking</AlertDialogClose>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </State>
        <State caption="Dialog and alert dialog triggers, hover and focus">
          <Dialog>
            <DialogTrigger data-preview="hover">View photograph</DialogTrigger>
            <DialogBackdrop />
            <DialogContent>
              <DialogTitle>Photograph</DialogTitle>
              <DialogDescription>The whole photograph, ungraded.</DialogDescription>
            </DialogContent>
          </Dialog>
          <AlertDialog>
            <AlertDialogTrigger data-preview="focus">Cancel booking</AlertDialogTrigger>
            <AlertDialogBackdrop />
            <AlertDialogContent>
              <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
              <AlertDialogDescription>Free cancellation until 12 Dec, 23:59.</AlertDialogDescription>
              <AlertDialogClose>Keep booking</AlertDialogClose>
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
              <TabsTab value="rooms" data-preview="focus">Rooms</TabsTab>
              <TabsTab value="photos" data-preview="hover">Photos</TabsTab>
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
            <CarouselIndicatorGroup aria-label="Choose a photograph">
              <CarouselIndicator page={1} aria-label="First photograph" />
              <CarouselIndicator page={2} aria-label="Second photograph" />
            </CarouselIndicatorGroup>
            <div data-slot="gallery-row">
              <CarouselPrevious data-preview="hover">Previous, hover</CarouselPrevious>
              <CarouselNext data-preview="focus">Next, focus</CarouselNext>
            </div>
          </Carousel>
        </State>
        <State caption="Toast">
          <Button onClick={() => toast("Price changed", { description: "The total is now 412 EUR.", action: { label: "Review", onAction: () => undefined } })}>Show notice</Button>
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
    <Section title="Sound and cues">
      <div data-slot="gallery-row">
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

/** The Deed of stay and its email from the booked demo's invented data: no request, no stay (R07.10.7, R07.10.8). */
function DeedSection() {
  const email = useMemo(() => deedEmail({ ...BOOKED_DEMO, bookingUrl: BOOKED_DEMO_URL }), []);
  // The preview frame is in the Tab order: its booking link points nowhere real, so it is shown as text here only.
  const previewHtml = useMemo(() => inertLinks(email.html), [email]);
  return (
    <Section title="Deed of stay and email">
      <p data-slot="gallery-note">Invented data, no request. The page and the email say the same things.</p>
      <div data-slot="gallery-deed" id="deed">
        <DeedOfStay {...BOOKED_DEMO} headingLevel={3} />
      </div>
      <div data-slot="gallery-email">
        <p data-slot="gallery-caption">The confirmation email: {email.subject}</p>
        <EmailPreview html={previewHtml} />
      </div>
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

/**
 * The gallery stays out of the index. The served page head carries the home page's robots tag (the build writes
 * it into index.html), so the gallery sets that one tag to noindex while it is shown, rather than adding a second.
 * The `X-Robots-Tag` header in `public/_headers` says the same to crawlers that run no script.
 */
function useNoIndex() {
  useEffect(() => {
    const found = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const tag = found ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "robots" }));
    const before = tag.getAttribute("content");
    tag.setAttribute("content", "noindex");
    return () => {
      if (found !== null && before !== null) found.setAttribute("content", before);
      else tag.remove();
    };
  }, []);
}

export default function Gallery() {
  useRouteAnnouncer("Gallery");
  useNoIndex();
  return (
    <div data-slot="gallery">
      <h1 tabIndex={-1}>Gallery</h1>
      <ButtonStates />
      <FieldStates />
      <ControlStates />
      <PopupStates />
      <DialogStates />
      <PanelStates />
      <HeaderControls />
      <RakedSection />
      <DeedSection />
      <LastFreeMinuteDemo />
      <Section title="Session and error states">
        <SessionStates />
      </Section>
      <FlagReadout />
    </div>
  );
}
