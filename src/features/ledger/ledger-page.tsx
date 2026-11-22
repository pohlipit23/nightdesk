import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { FieldDef, StayView, Traveler } from "../../../shared/schemas/stay";
import { expectedTravelers, leadIndex, offerFitsSearch } from "../../../shared/stay-rules";
import { ApiErrorState } from "../../app/api-error-state";
import { coverAllowedNow, usePageTurn } from "../../components/blood/page-turn";
import { classifyApiError, DEFAULT_RETRY_AFTER_SEC } from "../../app/api-error-kind";
import { Button } from "../../components/button";
import { useSecondsUntil } from "../../components/stay/price-actions";
import { stayRetryAfter, type StayGateApi } from "../../components/stay/stay-gate";
import { StaySummary } from "../../components/stay/stay-summary";
import { ApiClientError } from "../../lib/api/client";
import * as staysApi from "../../lib/api/stays";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { routeForState } from "../../lib/stay/route-for-state";
import { termsClause } from "../../lib/stay/terms-clause";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { LeadBlock, type LineState } from "./lead-block";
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
import { PartyList } from "./party-list";
import { createPenGate } from "./pen-gate";
import { SignButton } from "./sign-button";
import "./ledger.css";

// The focus request for the block's own message rather than a line.
const FORM_ERROR = "form";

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
  /** Plays the thumb-press cue when the guest signs; injected for tests. */
  playThumb?: () => void;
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
 * The guest ledger (R06.4, amended 2026-11-21, owner UAT): the plate, then one parchment sheet, the Terms of residence
 * (amended 2026-11-22, ledger and payment layout, the owner's pick "Signed in blood"): a sentence of contract built from
 * the held stay, entries on ink rules (the lead guest's name and the email, also the booking contact, then a "With" line
 * for each other guest), and at the foot the thumbprint that signs and goes to payment (a plain Continue at Lights On);
 * the stay summary stays beside it, small. Fields come from the API (R06.3.2); the entries are only the lead guest's
 * title, names and email.
 */
export function LedgerPage({ view, gate, api = staysApi, playPen, playThumb }: LedgerPageProps) {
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
          {/* The sheet is the terms of residence (R07.8.1); the plain meaning stays beside the name. */}
          <h2 data-part="sheet-title" data-slot="costume-heading">
            <span data-slot="costume-name">{ledgerCopy.sheet.costume}</span> <span data-slot="costume-plain">{ledgerCopy.sheet.plain}</span>
          </h2>
          {/* The one sentence of contract, built from the held stay's own facts (amended 2026-11-22, ledger and payment layout). */}
          <p data-part="terms-clause">{termsClause(view)}</p>
          <SheetBody load={load} view={view} gate={gate} api={api} playPen={play} {...(playThumb ? { playThumb } : {})} onRetry={retryFields} />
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

/**
 * The guests room by room, in search order, with their lines (R06.4.1): "Lead guest" for the first adult of room 1,
 * then "Adult 2", and "Child 1, age 7", counted within each room.
 */
export function guestGroups(view: Pick<StayView, "search" | "offer">, envelopes: readonly Traveler[]) {
  const lead = leadIndex(envelopes, view.offer.rooms);
  return view.search.rooms.map((_, r) => {
    const idx = view.offer.rooms[r]?.idx ?? r;
    const name = view.offer.rooms[r]?.name.trim() || "Room name not given";
    let adults = 0;
    let children = 0;
    const members = envelopes.flatMap((t, index) => {
      if (t.room !== idx) return [];
      if (t.type === "adult") {
        adults += 1;
        return [{ index, heading: index === lead ? ledgerCopy.leadGuest : ledgerCopy.adult(adults), lead: index === lead }];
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
  playThumb?: () => void;
}

function LedgerSheet({ view, gate, api, fields, playPen, playThumb }: SheetProps) {
  const { presentation, motion } = useFrightView();
  const { turn } = usePageTurn();
  // `perform` awaits saves and the prebook, so the `turn` it closed over can be stale by the time the stay is handed on:
  // the guest may have changed the motion preference or the level meanwhile. The latest `turn` is read after the await,
  // and the fright store itself is asked then too (coverAllowedNow), as the payment hand-off does.
  const latestTurn = useRef(turn);
  useEffect(() => {
    latestTurn.current = turn;
  }, [turn]);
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
  const [running, setRunning] = useState(false);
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
  // A rate limit holds the action, not only Try again, until its wait is over (R06.10.12).
  const waitLeft = useSecondsUntil(problem?.kind === "rate_limited" ? problem.until : null, gate.now);

  const party: Party = { search: view.search, offerRooms: view.offer.rooms };
  const fits = offerFitsSearch(view.search, view.offer.rooms);
  const ctx = () => ({ todayIso: localTodayIso(gate.now()) });

  // Lines are disabled while a call is on its way, so focus waits until they are back.
  const focused = useRef(0);
  useEffect(() => {
    if (focusRequest === null || gate.busy || focused.current === focusRequest.n) return;
    focused.current = focusRequest.n;
    const root = sheet.current;
    const target = root?.querySelector<HTMLElement>(
      focusRequest.key === FORM_ERROR
        ? `[data-section="guests"] [data-part="section-error"]`
        : `[data-key="${focusRequest.key}"] :is(input, [data-slot="select-trigger"])`,
    );
    target?.focus();
  }, [focusRequest, gate.busy]);

  const update = (event: LedgerEvent): LedgerForm => {
    formRef.current = ledgerReducer(formRef.current, event);
    setForm(formRef.current);
    return formRef.current;
  };

  const focusFirst = () => {
    const f = formRef.current;
    const key = firstInvalid(f) ?? (f.formError !== null ? FORM_ERROR : null);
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

  const fail = async (err: unknown, section: Section | null, quietText: string): Promise<void> => {
    if (section !== null && err instanceof ApiClientError && err.status === 400 && err.body.code === "invalid_request") {
      update({ type: "serverErrors", fields: err.body.fields ?? {}, fallback: ledgerCopy.rejected, unasked: ledgerCopy.unasked });
      focusFirst();
      return;
    }
    if (isStale(err)) {
      // Read again inside the running action, so nothing else starts against the old view.
      await gate.refresh();
      // Still here after the read: the stay is still on the ledger, so the Worker wants these details again.
      if (!alive.current) return;
      update({ type: "unsaved" });
      update({ type: "formError", message: ledgerCopy.resave });
      focusFirst();
      return;
    }
    // A save that timed out may have reached the booking system; it counts as unsaved until one is confirmed.
    if (section !== null) update({ type: "unsaved", section });
    problems.current += 1;
    const id = problems.current;
    const kind = classifyApiError(err);
    if (kind.kind === "rate_limited") {
      const retryAfter = stayRetryAfter(err, DEFAULT_RETRY_AFTER_SEC);
      setProblem({ kind: "rate_limited", retryAfter, until: gate.now() + retryAfter * 1000, id });
    } else if (kind.kind === "turnstile" || kind.kind === "cold_key") setProblem({ kind: "session", session: kind, id });
    else if (isQuiet(err)) setProblem({ kind: "quiet", text: quietText, id });
    else setProblem({ kind: "failed", id });
  };

  // One section, already checked: send it. False when it did not go through.
  const saveSection = async (section: Section): Promise<boolean> => {
    const sent = formRef.current;
    try {
      const next = section === "travelers" ? await api.saveTravelers(view.stayId, travelersOf(sent)) : await api.saveContact(view.stayId, contactOf(sent));
      update({ type: "saved", section, digest: sectionDigest(sent, section), ...(section === "travelers" ? { contact: next.contact } : {}) });
      gate.apply(next);
      return true;
    } catch (err) {
      await fail(err, section, ledgerCopy.quietSave);
      return false;
    }
  };

  // Continue to payment (R06.6.6): check the lead guest's lines, save what is unsaved (the travelers, then the
  // contact, as the Worker takes them), then check the price and the room.
  const perform = (): Promise<boolean> =>
    gate.run(async () => {
      // Try again sits in the note that is about to go; focus moves to the action it repeats first.
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('[data-part="problem"]') !== null) {
        sheet.current?.querySelector<HTMLElement>('[data-part="continue"]')?.focus();
      }
      setRunning(true);
      setProblem(null);
      setSaid("");
      try {
        if (hasErrors(update({ type: "submit", ctx: ctx(), party }))) {
          focusFirst();
          return;
        }
        setSaid(ledgerCopy.pending);
        if (isDirty(formRef.current, "travelers") && !(await saveSection("travelers"))) return setSaid("");
        if (!alive.current) return;
        if (isDirty(formRef.current, "contact") && !(await saveSection("contact"))) return setSaid("");
        if (!alive.current) return;
        try {
          const next = await api.prebook(view.stayId);
          // On to payment under hands on the glass (R07.7.1); a stay that stays here (a changed price) has no cover, and
          // neither has an answer that arrives after the guest left the ledger: nothing was handed on, so no hands appear
          // on an unrelated page (the gate still reconciles the stay if it is mounted).
          if (routeForState(next.state) === "payment" && alive.current && coverAllowedNow()) latestTurn.current(() => gate.apply(next));
          else gate.apply(next);
        } catch (err) {
          setSaid("");
          await fail(err, null, ledgerCopy.quietPrice);
        }
      } finally {
        setRunning(false);
      }
    });

  const line = (key: string): LineState => {
    const input = form.inputs.find((i) => i.key === key);
    const value = form.values[key] ?? "";
    return { value, error: form.errors[key], good: input !== undefined && isGood(input.field, value, ctx()) };
  };

  const held = gate.locked || waitLeft > 0 || (gate.busy && !running);
  const describedBy = gate.locked ? gate.lockNoteId : undefined;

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
      <section data-part="section" data-section="guests" aria-label="Guests">
        {form.formError !== null ? (
          <p role="alert" data-part="section-error" tabIndex={-1}>
            {form.formError}
          </p>
        ) : null}
        {/* A refusal the guest cannot put right here: the way back to this hotel's rooms, same dates and party. */}
        {form.formError === ledgerCopy.unasked ? (
          <Link to={hotelUrl(view)} data-part="another-room">
            {ledgerCopy.anotherRoom}
          </Link>
        ) : null}
        <LeadBlock inputs={form.inputs} line={line} disabled={gate.busy} onChange={onChange} onCommit={onCommit} />
        <PartyList rooms={groups} />
      </section>
      <div data-part="actions">
        {presentation === "full" ? (
          // At Witching Hour the step is a thumb held to sign; at reduced motion one press signs (R07.8.4, R07.8.8).
          <SignButton
            onSign={perform}
            pending={running}
            held={held}
            heldNoteId={describedBy}
            hold={motion === "full"}
            {...(playThumb ? { playThumb } : {})}
          />
        ) : (
          <Button
            variant="primary"
            data-part="continue"
            disabled={held}
            focusableWhenDisabled
            aria-describedby={describedBy}
            pendingAnnouncement={ledgerCopy.pending}
            onClick={perform}
          >
            {ledgerCopy.continue}
          </Button>
        )}
      </div>
      <p role="status" data-part="said">
        {said}
      </p>
      {problem !== null ? <ActionProblem key={problem.id} problem={problem} onRetry={perform} now={gate.now} /> : null}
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
