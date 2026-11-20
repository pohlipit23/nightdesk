import { useEffect, useRef, useState } from "react";
import type { FieldDef, StayView, Traveler } from "../../../shared/schemas/stay";
import { expectedTravelers, offerFitsSearch } from "../../../shared/stay-rules";
import { ApiErrorState } from "../../app/api-error-state";
import { classifyApiError, DEFAULT_RETRY_AFTER_SEC } from "../../app/api-error-kind";
import { Button } from "../../components/button";
import { FieldLegend, FieldSet } from "../../components/field";
import { useSecondsUntil } from "../../components/stay/price-actions";
import { stayRetryAfter, type StayGateApi } from "../../components/stay/stay-gate";
import { StaySummary } from "../../components/stay/stay-summary";
import { ApiClientError } from "../../lib/api/client";
import * as staysApi from "../../lib/api/stays";
import { useSound } from "../../sound/use-sound";
import { ContactBlock } from "./contact-block";
import { ledgerCopy } from "./ledger-copy";
import {
  contactOf,
  createLedgerForm,
  firstInvalid,
  hasErrors,
  isDirty,
  isGood,
  ledgerReducer,
  localTodayIso,
  sectionDigest,
  travelersOf,
  type LedgerEvent,
  type LedgerForm,
  type Party,
  type Section,
} from "./ledger-form";
import { createPenGate } from "./pen-gate";
import { TravelerBlock, type LineState } from "./traveler-block";
import "./ledger.css";

export interface LedgerApi {
  getStayFields(id: string): Promise<FieldDef[]>;
  saveTravelers(id: string, travelers: Traveler[]): Promise<StayView>;
  saveContact(id: string, contact: { values: Record<string, string> }): Promise<StayView>;
  prebook(id: string): Promise<StayView>;
}

export interface LedgerPageProps {
  view: StayView;
  gate: StayGateApi;
  api?: LedgerApi;
  /** Plays the pen-scratch cue; the sound engine applies mute, level and its own gap. Injected for tests. */
  playPen?: () => void;
}

type FieldsLoad = { status: "loading" } | { status: "ready"; fields: FieldDef[] } | { status: "failed"; error: unknown };

/** Why the last action did not finish, shown under the actions with a way to try again. */
type Problem =
  | { kind: "rate_limited"; retryAfter: number; until: number; id: number }
  | { kind: "session"; session: { kind: "turnstile" } | { kind: "cold_key" }; id: number }
  | { kind: "quiet"; text: string; id: number }
  | { kind: "failed"; id: number };

function isCode(err: unknown, ...codes: string[]): err is ApiClientError {
  return err instanceof ApiClientError && codes.includes(err.body.code);
}

/** The partner did not answer in time or answered with something unreadable: the step can simply be tried again. */
function isQuiet(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  return err.status === 0 || err.status === 502 || err.status === 504 || isCode(err, "partner_timeout", "partner_unavailable", "partner_contract");
}

/** The Worker no longer holds the stay in a state this page can act on: read it again and let the gate route. */
function isStale(err: unknown): boolean {
  return err instanceof ApiClientError && (err.status === 409 || err.status === 404 || err.body.code === "invalid_state" || err.body.code === "not_found");
}

/**
 * The guest ledger (R06.4): the plate, the parchment sheet with one group per room and one block per guest, the
 * booking contact, and the actions; the stay summary beside it. Fields come from the API (R06.3.2).
 */
export function LedgerPage({ view, gate, api = staysApi, playPen }: LedgerPageProps) {
  const sound = useSound();
  const play = playPen ?? (() => sound.play("pen-scratch"));
  const plate = useRef<HTMLHeadingElement>(null);
  const [load, setLoad] = useState<FieldsLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const stayId = view.stayId;

  useEffect(() => {
    plate.current?.focus();
  }, []);

  useEffect(() => {
    let live = true;
    api.getStayFields(stayId).then(
      (fields) => {
        if (live) setLoad({ status: "ready", fields });
      },
      (error: unknown) => {
        if (!live) return;
        // The stay moved on: read it again so the gate can route. If this page is still the right one, ask for the
        // lines once more; a second refusal is shown with Try again rather than waiting for ever.
        if (isStale(error) && attempt === 0) {
          void gate.refresh().then(() => {
            if (live) setAttempt((n) => n + 1);
          });
        } else setLoad({ status: "failed", error });
      },
    );
    return () => {
      live = false;
    };
    // The gate's refresh is stable for the visit; fields are read once per stay and attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, stayId, attempt]);

  const retryFields = () => {
    // Try again is about to go with its note: focus waits on the page heading, so it is not lost to the body
    // whether the lines arrive or the note comes back.
    plate.current?.focus();
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  };

  return (
    <div data-slot="ledger">
      <div data-part="column">
        <h1 ref={plate} tabIndex={-1} data-part="plate" data-slot="costume-heading">
          <span data-slot="costume-name">{ledgerCopy.plate.costume}</span>{" "}
          <span data-slot="costume-plain">{ledgerCopy.plate.plain}</span>
        </h1>
        <div data-part="sheet">
          <SheetBody load={load} view={view} gate={gate} api={api} playPen={play} onRetry={retryFields} />
        </div>
      </div>
      <StaySummary view={view} now={gate.now} />
    </div>
  );
}

function SheetBody({ load, onRetry, ...rest }: Omit<SheetProps, "fields"> & { load: FieldsLoad; onRetry: () => void }) {
  switch (load.status) {
    case "loading":
      return (
        <p role="status" data-part="loading">
          {ledgerCopy.loadingFields}
        </p>
      );
    case "failed":
      return <LoadProblem error={load.error} onRetry={onRetry} now={rest.gate.now} />;
    case "ready":
      return <LedgerSheet {...rest} fields={load.fields} />;
  }
}

function LoadProblem({ error, onRetry, now }: { error: unknown; onRetry: () => void; now: () => number }) {
  const kind = classifyApiError(error);
  // The stay API may ask for a longer wait than the shell-wide cap; keep its own figure.
  if (kind.kind === "rate_limited") return <ApiErrorState kind={{ kind: "rate_limited", retryAfter: stayRetryAfter(error, kind.retryAfter) }} onRetry={onRetry} now={now} />;
  if (kind.kind !== "other") return <ApiErrorState kind={kind} onRetry={onRetry} now={now} />;
  const quiet = isCode(error, "partner_timeout", "partner_unavailable");
  return (
    <div data-part="problem">
      <p>{quiet ? ledgerCopy.quietFields : ledgerCopy.failed}</p>
      <Button variant="primary" onClick={onRetry}>
        {ledgerCopy.tryAgain}
      </Button>
    </div>
  );
}

type Action = "travelers" | "contact" | "continue";
const ACTION_PART: Readonly<Record<Action, string>> = { travelers: "save-guests", contact: "save-contact", continue: "continue" };

/**
 * The guests room by room, in search order, with their headings (R06.4.1): "Lead guest" for the first adult of
 * room 1, then "Adult 2", and "Child 1, age 7", counted within each room.
 */
export function guestGroups(view: Pick<StayView, "search" | "offer">, envelopes: readonly Traveler[]) {
  return view.search.rooms.map((_, r) => {
    const idx = view.offer.rooms[r]?.idx ?? r;
    const name = view.offer.rooms[r]?.name.trim() || "Room name not given";
    let adults = 0;
    let children = 0;
    const members = envelopes.flatMap((t, index) => {
      if (t.room !== idx) return [];
      if (t.type === "adult") {
        adults += 1;
        return [{ index, heading: r === 0 && adults === 1 ? ledgerCopy.leadGuest : ledgerCopy.adult(adults) }];
      }
      children += 1;
      return [{ index, heading: ledgerCopy.child(children, t.age ?? 0) }];
    });
    return { name, members };
  });
}

interface SheetProps {
  view: StayView;
  gate: StayGateApi;
  api: LedgerApi;
  fields: FieldDef[];
  playPen: () => void;
}

function LedgerSheet({ view, gate, api, fields, playPen }: SheetProps) {
  const [envelopes] = useState<Traveler[]>(() => expectedTravelers(view.search, view.offer.rooms));
  const [groups] = useState(() => guestGroups(view, envelopes));
  const [initial] = useState<LedgerForm>(() => createLedgerForm(fields, envelopes, view));
  const [form, setForm] = useState<LedgerForm>(initial);
  // The latest form for handlers that run across awaits; renders read `form`.
  const formRef = useRef<LedgerForm>(initial);
  const [initialGood] = useState(() =>
    Object.fromEntries(initial.inputs.map((i) => [i.key, isGood(i.field, initial.values[i.key] ?? "")])),
  );
  const lastGood = useRef<Record<string, boolean>>(initialGood);
  const [pen] = useState(() => createPenGate());
  const [running, setRunning] = useState<Action | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [said, setSaid] = useState("");
  const [focusRequest, setFocusRequest] = useState<{ key: string; n: number } | null>(null);
  const problems = useRef(0);
  const sheet = useRef<HTMLDivElement>(null);
  // False once the page has left: a Continue still on its way starts no further call.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // A rate limit holds every action, not only Try again, until its wait is over (R06.10.12).
  const waitLeft = useSecondsUntil(problem?.kind === "rate_limited" ? problem.until : null, gate.now);

  const party: Party = { search: view.search, offerRooms: view.offer.rooms };
  const fits = offerFitsSearch(view.search, view.offer.rooms);
  const contactLocked = view.state !== "travelers_saved" && view.state !== "contact_saved";
  const ctx = () => ({ todayIso: localTodayIso(gate.now()) });

  // Lines are disabled while a call is on its way, so focus waits until they are back.
  const focused = useRef(0);
  useEffect(() => {
    if (focusRequest === null || gate.busy || focused.current === focusRequest.n) return;
    focused.current = focusRequest.n;
    const root = sheet.current;
    const target = root?.querySelector<HTMLElement>(
      focusRequest.key.startsWith("section:")
        ? `[data-section="${focusRequest.key.slice(8)}"] [data-part="section-error"]`
        : `[data-key="${focusRequest.key}"] :is(input, [data-slot="select-trigger"])`,
    );
    target?.focus();
  }, [focusRequest, gate.busy]);

  const update = (event: LedgerEvent): LedgerForm => {
    formRef.current = ledgerReducer(formRef.current, event);
    setForm(formRef.current);
    return formRef.current;
  };

  const focusFirst = (section: Section) => {
    const f = formRef.current;
    const key = firstInvalid(f, section) ?? (f.sectionErrors[section] !== null ? `section:${section}` : null);
    if (key !== null) setFocusRequest((r) => ({ key, n: (r?.n ?? 0) + 1 }));
  };

  // pen-scratch when a line goes from empty or invalid to valid (R06.4.4), through the gate.
  const judge = (key: string, value: string) => {
    const input = formRef.current.inputs.find((i) => i.key === key);
    if (input === undefined) return;
    const good = isGood(input.field, value, ctx());
    const was = lastGood.current[key] ?? false;
    lastGood.current[key] = good;
    if (!was && good && pen.allow(key, gate.now())) playPen();
  };

  const onChange = (key: string, value: string) => {
    const touched = formRef.current.touched[key] === true;
    update({ type: "change", key, value, ctx: ctx() });
    if (touched) {
      judge(key, value);
      return;
    }
    // An untouched line emptied or spoiled while typing counts as not good, so the cue plays when it is put right.
    const input = formRef.current.inputs.find((i) => i.key === key);
    if (input !== undefined && !isGood(input.field, value, ctx())) lastGood.current[key] = false;
  };

  const onCommit = (key: string, value: string) => {
    update({ type: "blur", key, ctx: ctx() });
    judge(key, value);
  };

  const lastRetry = useRef<Action>("continue");
  const fail = async (err: unknown, section: Section | null, retry: Action, quietText: string): Promise<void> => {
    if (section !== null && err instanceof ApiClientError && err.status === 400 && err.body.code === "invalid_request") {
      update({ type: "serverErrors", section, fields: err.body.fields ?? {}, fallback: ledgerCopy.rejected });
      focusFirst(section);
      return;
    }
    if (isStale(err)) {
      // Read again inside the running action, so nothing else starts against the old view.
      await gate.refresh();
      // Still here after the read: the stay is still on the ledger, so the Worker wants these details again.
      if (!alive.current) return;
      update({ type: "unsaved" });
      update({ type: "formError", section: section ?? "travelers", message: ledgerCopy.resave });
      focusFirst(section ?? "travelers");
      return;
    }
    // A save that timed out may have reached the booking system; it counts as unsaved until one is confirmed.
    if (section !== null) update({ type: "unsaved", section });
    problems.current += 1;
    const id = problems.current;
    lastRetry.current = retry;
    const kind = classifyApiError(err);
    if (kind.kind === "rate_limited") {
      const retryAfter = stayRetryAfter(err, DEFAULT_RETRY_AFTER_SEC);
      setProblem({ kind: "rate_limited", retryAfter, until: gate.now() + retryAfter * 1000, id });
    } else if (kind.kind === "turnstile" || kind.kind === "cold_key") setProblem({ kind: "session", session: kind, id });
    else if (isQuiet(err)) setProblem({ kind: "quiet", text: quietText, id });
    else setProblem({ kind: "failed", id });
  };

  // One section: check it with the shared rules, then send it. False when it did not go through.
  const saveSection = async (section: Section, retry: Action): Promise<boolean> => {
    const checked = update({ type: "submit", section, ctx: ctx(), party });
    if (hasErrors(checked, section)) {
      focusFirst(section);
      return false;
    }
    try {
      const next =
        section === "travelers"
          ? await api.saveTravelers(view.stayId, travelersOf(checked))
          : await api.saveContact(view.stayId, contactOf(checked));
      update({ type: "saved", section, digest: sectionDigest(checked, section) });
      gate.apply(next);
      return true;
    } catch (err) {
      await fail(err, section, retry, ledgerCopy.quietSave);
      return false;
    }
  };

  const perform = (action: Action): Promise<boolean> =>
    gate.run(async () => {
      // Try again sits in the note that is about to go; focus moves to the action it repeats first.
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('[data-part="problem"]') !== null) {
        sheet.current?.querySelector<HTMLElement>(`[data-part="${ACTION_PART[action]}"]`)?.focus();
      }
      setRunning(action);
      setProblem(null);
      setSaid("");
      try {
        if (action === "travelers") {
          if (await saveSection("travelers", action)) setSaid(ledgerCopy.savedGuests);
          return;
        }
        if (action === "contact") {
          if (await saveSection("contact", action)) setSaid(ledgerCopy.savedContact);
          return;
        }
        // Continue to payment (R06.6.6): save what is unsaved, then check the price and the room.
        setSaid(ledgerCopy.pending);
        if (isDirty(formRef.current, "travelers") && !(await saveSection("travelers", action))) return setSaid("");
        if (!alive.current) return;
        if (isDirty(formRef.current, "contact") && !(await saveSection("contact", action))) return setSaid("");
        if (!alive.current) return;
        try {
          gate.apply(await api.prebook(view.stayId));
        } catch (err) {
          setSaid("");
          await fail(err, null, action, ledgerCopy.quietPrice);
        }
      } finally {
        setRunning(null);
      }
    });

  const line = (key: string): LineState => {
    const input = form.inputs.find((i) => i.key === key);
    const value = form.values[key] ?? "";
    return { value, error: form.errors[key], good: input !== undefined && isGood(input.field, value, ctx()) };
  };

  const held = (action: Action) => gate.locked || waitLeft > 0 || (gate.busy && running !== action);
  const describedBy = gate.locked ? gate.lockNoteId : undefined;
  const travelerInputs = (i: number) => form.inputs.filter((input) => input.traveler === i);
  const contactInputs = form.inputs.filter((input) => input.section === "contact");

  if (!fits) {
    return (
      <p role="alert" data-part="section-error">
        {ledgerCopy.mismatch}
      </p>
    );
  }

  return (
    <div ref={sheet} data-part="form">
      <p data-part="intro">{ledgerCopy.intro}</p>
      <section data-part="section" data-section="travelers" aria-label="Guests">
        {form.sectionErrors.travelers !== null ? (
          <p role="alert" data-part="section-error" tabIndex={-1}>
            {form.sectionErrors.travelers}
          </p>
        ) : null}
        {groups.map(({ name, members }, r) => (
          <FieldSet key={r} data-part="room">
            <FieldLegend data-part="room-legend">{ledgerCopy.room(r + 1, name)}</FieldLegend>
            {members.map(({ index, heading }) => {
              const t = envelopes[index];
              if (t === undefined) return null;
              return (
                <TravelerBlock
                  key={index}
                  traveler={t}
                  heading={heading}
                  inputs={travelerInputs(index)}
                  line={line}
                  autofillSection={index === 0 ? null : `guest${index + 1}`}
                  disabled={gate.busy}
                  onChange={onChange}
                  onCommit={onCommit}
                />
              );
            })}
          </FieldSet>
        ))}
      </section>
      <ContactBlock
        inputs={contactInputs}
        line={line}
        locked={contactLocked}
        busy={gate.busy}
        sectionError={form.sectionErrors.contact}
        onChange={onChange}
        onCommit={onCommit}
      />
      <div data-part="actions">
        <Button
          data-part="save-guests"
          disabled={held("travelers")}
          focusableWhenDisabled
          aria-describedby={describedBy}
          onClick={() => perform("travelers")}
        >
          {ledgerCopy.saveGuests}
        </Button>
        <Button
          data-part="save-contact"
          disabled={held("contact") || contactLocked}
          focusableWhenDisabled
          aria-describedby={describedBy}
          onClick={() => perform("contact")}
        >
          {ledgerCopy.saveContact}
        </Button>
        <Button
          variant="primary"
          data-part="continue"
          disabled={held("continue")}
          focusableWhenDisabled
          aria-describedby={describedBy}
          pendingAnnouncement={ledgerCopy.pending}
          onClick={() => perform("continue")}
        >
          {ledgerCopy.continue}
        </Button>
      </div>
      <p role="status" data-part="said">
        {said}
      </p>
      {problem !== null ? <ActionProblem key={problem.id} problem={problem} onRetry={() => perform(lastRetry.current)} now={gate.now} /> : null}
    </div>
  );
}

function ActionProblem({ problem, onRetry, now }: { problem: Problem; onRetry: () => Promise<boolean>; now: () => number }) {
  const box = useRef<HTMLDivElement>(null);
  // The note appears under the actions; bring it into view without moving focus from the button pressed.
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  if (problem.kind === "session") {
    return (
      <div data-part="problem" ref={box}>
        <ApiErrorState kind={problem.session} onRetry={async () => void (await onRetry())} />
      </div>
    );
  }
  if (problem.kind === "rate_limited") {
    return (
      <div data-part="problem" ref={box}>
        <ApiErrorState kind={{ kind: "rate_limited", retryAfter: problem.retryAfter }} onRetry={async () => void (await onRetry())} now={now} />
      </div>
    );
  }
  return (
    <div data-part="problem" role="alert" ref={box}>
      <p>{problem.kind === "quiet" ? problem.text : ledgerCopy.failed}</p>
      <Button variant="primary" onClick={async () => void (await onRetry())}>
        {ledgerCopy.tryAgain}
      </Button>
    </div>
  );
}

export default LedgerPage;
