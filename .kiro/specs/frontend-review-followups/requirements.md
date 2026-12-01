# Requirements Document

## Introduction

This spec implements the follow-up plan in `docs/plans/2026-11-28-frontend-review-followups.md`, written after a read-only front-end review of Night Desk at commit `e04e785`. The review found problems in loading and caching, touch and Safari behaviour, phone layout and browser coverage.

The spec covers three groups of work:

- Task 1, loading and caching: findings P1, P2, P5, X6 and X7.
- Task 2, touch, input and Safari fixes: findings P4, X2, X3, X4, X5 and X8.
- Task 3, phone layout, WebKit coverage and the device pass: findings U1 to U4, X1 and P3.

The owner decisions of 2026-11-28 are fixed inputs:

1. The narrow hall keeps its 560 px minimum height, and the page scrolls on small phones.
2. The room door uses shorter gashes on a phone.
3. WebKit runs in CI on a macOS runner only on pushes to `main`, before a deploy.

Out of scope: moving the SPA to `zod/mini`, pausing the blood canvas off screen with an IntersectionObserver, and Firefox support.

Owner-only items are recorded as owner steps and are not implemented by this spec: the fallback font metric overrides in `src/theme/fonts.css` (finding P3, the file is read-only) and the manual pass on a real Mac, iPhone and Android phone.

Constraints from workspace steering that apply to every requirement: `FIXTURE_MODE="true"` for all tests, no live partner or Stripe calls, `npm run typecheck` clean, no raw colour, spacing or duration values in components (`npm run lint:tokens`), canvas animation only in `src/components/blood/`, the haunting never blocks, delays or fakes the booking, and the CSP in `public/_headers` allows only the origins already named in `security.md`. The initial JavaScript budget is 200 KB gzip (184.1 KB at review time).

## Glossary

- **Night_Desk**: The Night Desk single-page application and its Cloudflare Worker, served at `https://nightdesk.09-09-09.com`.
- **Static_Asset_Headers**: The header rules in `public/_headers`, applied by Workers Static Assets.
- **Hashed_Asset**: A build output file under `/assets/` whose file name contains a content hash.
- **Initial_JS**: The JavaScript the browser must load before the first scene renders, measured in gzip bytes by `scripts/check-bundle-size.mjs`.
- **Bundle_Size_Check**: The script `scripts/check-bundle-size.mjs`, run by `npm run build`.
- **Search_Door**: The first scene, served at `/`.
- **Search_Door_Chunk**: The lazy-loaded JavaScript chunk and CSS file that render the Search_Door.
- **Entry_Chunk**: The `index-*.js` file that Vite emits as the application entry.
- **Build_Target**: The Vite `build.target` setting.
- **Browser_Baseline**: The lowest supported browser versions: Safari 16.4, iOS 16.4, Chrome 111 and Edge 111.
- **Hall**: The corridor view of search results in `src/features/search/`, which is one view of the results list.
- **Hall_Root**: The root element of the Hall in `hall.tsx`.
- **Eye**: The element matched by `[data-part="eye"]` in the Hall, the only reader of the tilt values.
- **Tilt_Properties**: The CSS custom properties `--hall-tilt-x` and `--hall-tilt-y`.
- **Hall_View**: The interactive Hall surface on which a vertical swipe walks the corridor.
- **Narrow_Hall**: The Hall layout below the narrow breakpoint, whose minimum height is `HALL_BLOCK_NARROW` (560 px).
- **Small_Phone**: A phone viewport of 667 px height or less, such as the iPhone SE.
- **Walk_Buttons**: The controls that walk the Hall forward and back.
- **Hover_Rule**: Any CSS rule that uses the `:hover` pseudo-class, plus the `nd-hover` Tailwind variant in `global.css`.
- **Hover_Media_Query**: The CSS condition `@media (hover: hover)`.
- **Gallery_Preview_Selector**: The `data-preview~="hover"` attribute selectors used by `/gallery` to show hover states.
- **Ledger_Input**: A text input in the guest ledger, which at Witching Hour has `color: transparent` over the blood echo.
- **Autofill_Rule**: A CSS rule that uses `:autofill` or `:-webkit-autofill` on a Ledger_Input.
- **Fright_Level**: One of the two presentation levels, Lights On and Witching Hour. Witching Hour is the default.
- **Sound_Engine**: The Web Audio engine in `src/sound/engine.ts`.
- **Audio_Context_State**: The state of the Web Audio context: `running`, `suspended`, `closed` or the iOS-specific `interrupted`.
- **Sound_Status**: The engine's `status` value, which becomes `unavailable` when sound cannot play.
- **Gesture**: A user-initiated event (pointer, touch, key press) that browsers accept as permission to resume audio.
- **Page_Turn_Frost**: The frost layer in `page-turn-stage.tsx` that currently uses an SVG `feTurbulence` filter.
- **Noise_Tile**: A small tiled noise image that replaces the feTurbulence filter in the Page_Turn_Frost.
- **Scroll_Area**: One of the three scrollable regions styled in `house.css`, `photos.css` and `room-plates.css`.
- **Scrollbar_Fallback**: `::-webkit-scrollbar` rules that style a Scroll_Area in Safari before 18.2, built from tokens.
- **Search_Door_Board**: The board on the Search_Door that holds the destination, dates and guests fields.
- **Handprint**: The handprint scenery drawn near the Search_Door_Board.
- **Date_Fields**: The Check-in and Check-out fields on the Search_Door.
- **Room_Door**: The hotel page at `/hotel/:id`.
- **Gashes**: The photo viewport slits in the Room_Door.
- **Rates_Heading**: The heading that introduces the room rates ("Check rates") on the Room_Door.
- **Header**: The application header that holds the brand lamp and the sound control.
- **Narrow_Breakpoint**: The existing breakpoint below which the Narrow_Hall and the phone layouts apply.
- **WebKit_Smoke_Project**: A Playwright project that runs the search to Deed flow and a Hall screenshot check in WebKit.
- **CI_Workflow**: The GitHub Actions workflows in `.github/workflows/`.
- **Deploy_Workflow**: `.github/workflows/deploy.yml`.
- **Lights_On_Level**: The Fright_Level with a plain presentation, no scenery and no blood.
- **Witching_Hour_Level**: The Fright_Level with the full costume.
- **Owner_Steps_Record**: The section of `docs/plans/2026-11-28-frontend-review-followups.md` and `.kiro/steering/status.md` that lists work left to the owner.
- **Asset_Licence_Register**: `docs/asset-licences.md`.

## Requirements

### Requirement 1: Cache hashed assets

**User Story:** As a returning visitor, I want the app's fingerprinted files cached, so that a repeat visit does not revalidate about 20 modules, the fonts and each route chunk.

#### Acceptance Criteria

1. THE Static_Asset_Headers SHALL set `Cache-Control: public, max-age=31536000, immutable` for every path under `/assets/*`.
2. THE Static_Asset_Headers SHALL leave the HTML documents on the default revalidating cache policy.
3. THE Static_Asset_Headers SHALL keep every existing header rule, including the Content Security Policy.
4. THE Night_Desk build SHALL emit a content hash in the file name of every JavaScript, CSS and font file under `/assets/`.
5. WHEN a deploy completes, THE Deploy_Workflow SHALL check that a live `/assets/*` response carries the immutable cache rule.
6. THE Night_Desk test suite SHALL include a Node test that parses `public/_headers` and fails when the `/assets/*` rule is absent or differs from the rule in criterion 1.

### Requirement 2: Shorten the first-scene loading chain

**User Story:** As a first-time visitor, I want the Search_Door to appear without waiting for a chain of requests, so that the first scene is usable sooner.

#### Acceptance Criteria

1. WHEN the browser requests `/`, THE Night_Desk SHALL start loading the Search_Door_Chunk and its CSS in parallel with the Entry_Chunk.
2. THE Night_Desk `index.html` SHALL preload the Newsreader 400 latin woff2 file and the Bodoni Moda 700 latin woff2 file.
3. THE Night_Desk `index.html` SHALL declare a `preconnect` to `https://challenges.cloudflare.com`.
4. THE Night_Desk SHALL keep the Initial_JS at or under 200 KB gzip, as measured by the Bundle_Size_Check.
5. IF the Bundle_Size_Check measures the Initial_JS above 200 KB gzip, THEN THE Bundle_Size_Check SHALL fail the build.
6. THE Night_Desk SHALL take the font file names for the preload links from the built output, so that a font file rename does not leave a dead preload link.
7. THE Night_Desk SHALL keep `src/theme/fonts.css`, `src/theme/tokens.css` and `src/theme/tokens.ts` unchanged.

### Requirement 3: Remove the unused entry preload

**User Story:** As a Safari user, I want a clean browser console, so that the "preloaded but not used" warning does not appear on every load.

#### Acceptance Criteria

1. THE Night_Desk Vite configuration SHALL set `build.modulePreload.resolveDependencies` so that the built HTML and the preload helper add no modulepreload for the Entry_Chunk from a lazy chunk.
2. THE Night_Desk SHALL keep modulepreload for the lazy chunks that a route needs.
3. WHEN the built app loads at `/`, THE Night_Desk SHALL log no "preloaded using link preload but not used" warning in the browser console.
4. THE Night_Desk test suite SHALL include a test that reads the built `dist/` HTML and the Vite configuration and fails when a modulepreload link for the Entry_Chunk is present.

### Requirement 4: Limit the Hall tilt cost

**User Story:** As a visitor moving the pointer over the Hall, I want the tilt to stay cheap, so that the 3D subtree is not restyled on every pointer frame.

#### Acceptance Criteria

1. WHEN the pointer moves over the Hall, THE Hall SHALL write the Tilt_Properties on the Eye element and not on the Hall_Root.
2. WHEN the pointer moves over the Hall, THE Hall SHALL read the Hall box from a size stored by the existing ResizeObserver and SHALL NOT call `getBoundingClientRect()` in the pointer handler.
3. WHEN the Hall box is resized, THE Hall SHALL update the stored size before the next pointer frame.
4. THE Eye SHALL render the same tilt as before the change for the same pointer position and the same Hall box.
5. WHILE the Fright_Level is Lights_On_Level, THE Hall SHALL write no Tilt_Properties.
6. THE Night_Desk test suite SHALL include a test that fails when the Tilt_Properties are written on the Hall_Root.
7. THE existing Hall tilt and motion tests SHALL pass.

### Requirement 5: Declare the browser baseline

**User Story:** As a maintainer, I want the supported browsers written down and enforced by the build, so that code and CSS do not silently rely on features the baseline lacks.

#### Acceptance Criteria

1. THE Night_Desk Vite configuration SHALL set the Build_Target to `chrome111`, `edge111`, `safari16.4` and `ios16.4`.
2. THE `tech.md` steering file SHALL state the Browser_Baseline with a note "amended 2026-11-28, frontend review follow-ups".
3. WHEN `npm run build` runs, THE Night_Desk build SHALL complete with the Build_Target of criterion 1.
4. IF the build output contains JavaScript syntax above the Build_Target, THEN THE build SHALL fail.
5. THE Night_Desk SHALL keep the Initial_JS at or under 200 KB gzip after the Build_Target change.

### Requirement 6: Walk the Hall by vertical swipe without scrolling the page

**User Story:** As a phone user, I want a vertical swipe on the corridor to walk it, so that the gesture does not scroll the page instead.

#### Acceptance Criteria

1. THE Hall_View SHALL set `touch-action: pan-x pinch-zoom`.
2. THE Night_Desk SHALL apply that `touch-action` to the Hall_View only and to no other element.
3. WHEN a user swipes vertically on the Hall_View on a touch device, THE Hall SHALL walk the corridor and THE page SHALL NOT scroll.
4. THE Narrow_Hall SHALL keep its minimum height of `HALL_BLOCK_NARROW` (560 px).
5. WHILE the viewport is a Small_Phone, THE Night_Desk page SHALL scroll through the parts outside the Hall_View, which are the Header, the brass plate and the button bar.
6. WHILE the viewport is a Small_Phone, THE Walk_Buttons SHALL be reachable by scrolling the page.
7. THE Walk_Buttons SHALL keep working by click, tap and keyboard.
8. THE Night_Desk test suite SHALL include an e2e test with `hasTouch` that a vertical swipe on the Hall_View changes the walked position and leaves `window.scrollY` unchanged.
9. THE Night_Desk test suite SHALL include an e2e test at a 667 px high viewport that scrolls to the Walk_Buttons and activates them.

### Requirement 7: Apply hover styles only where hover exists

**User Story:** As a touch user, I want a tapped control to drop its hover look, so that iOS and Android do not leave controls looking hovered.

#### Acceptance Criteria

1. THE Night_Desk stylesheets SHALL place every Hover_Rule inside a Hover_Media_Query.
2. THE Night_Desk Tailwind configuration SHALL define the `nd-hover` variant so that it applies only inside a Hover_Media_Query.
3. THE Night_Desk SHALL keep every Gallery_Preview_Selector working, so that `/gallery` still shows the hover state of a control on a touch device.
4. WHEN a touch user taps a control, THE control SHALL show no hover style after the tap ends.
5. THE Night_Desk test suite SHALL include a CSS audit test that fails when a bare `:hover` selector appears outside a Hover_Media_Query, with an explicit allowance list for the Gallery_Preview_Selector.
6. THE CSS audit test SHALL scan every CSS file under `src/` and every class string that uses the `nd-hover` variant.
7. THE existing `npm run lint:tokens` check SHALL pass.

### Requirement 8: Style browser autofill in the ledger

**User Story:** As a guest filling in the ledger, I want autofilled text to stay readable on the parchment, so that the browser's own text colour and tint do not break the Witching Hour presentation.

#### Acceptance Criteria

1. WHILE the Fright_Level is Witching_Hour_Level, THE Ledger_Input SHALL match an Autofill_Rule that sets `-webkit-text-fill-color: transparent` and an inset parchment `box-shadow`.
2. THE Autofill_Rule SHALL use `:autofill` and `:-webkit-autofill` in separate selectors, so that a browser that rejects one selector still applies the other.
3. WHILE the Fright_Level is Lights_On_Level, THE Ledger_Input SHALL keep the system's own text colour on autofill.
4. WHILE the browser uses forced colours, THE Ledger_Input SHALL keep the system's own text colour on autofill.
5. THE Autofill_Rule SHALL take every colour from `--nd-` tokens.
6. THE Night_Desk test suite SHALL include a CSS test that the Autofill_Rule exists for Witching_Hour_Level and is absent for Lights_On_Level and forced colours.
7. THE Ledger_Input SHALL keep its accessible name, its focus ring and its contrast for the blood echo after the change.

### Requirement 9: Recover sound on iOS after backgrounding

**User Story:** As an iPhone user, I want sound to come back after I return to the app, so that a failed background resume does not turn sound off for the session.

#### Acceptance Criteria

1. WHILE the Audio_Context_State is not `running` and the user has chosen sound on, THE Sound_Engine SHALL call `resume()` on the next Gesture.
2. WHEN the Audio_Context_State is `interrupted`, THE Sound_Engine SHALL treat it as a recoverable state and SHALL NOT set the Sound_Status to `unavailable`.
3. IF a `resume()` call rejects after a `visibilitychange` event, THEN THE Sound_Engine SHALL keep the Sound_Status that it had before the call and SHALL retry on the next Gesture.
4. IF a `resume()` call rejects during a Gesture, THEN THE Sound_Engine SHALL keep trying on later Gestures.
5. IF the browser does not provide Web Audio, THEN THE Sound_Engine SHALL set the Sound_Status to `unavailable`.
6. THE Sound_Engine SHALL call `resume()` only from a Gesture handler or a `visibilitychange` handler, and SHALL NOT start audio without a Gesture.
7. THE Night_Desk test suite SHALL include engine unit tests for the retry on the next Gesture, the `interrupted` state, and a rejected background resume that leaves the Sound_Status unchanged.
8. THE engine unit tests SHALL control the Audio_Context with a fake and SHALL NOT use real audio output.

### Requirement 10: Replace the frost filter with a noise tile

**User Story:** As a Safari user, I want the page turn to avoid a full-screen SVG filter, so that the frost does not cost a CPU-drawn filter on every frame.

#### Acceptance Criteria

1. THE Page_Turn_Frost SHALL draw its noise from a Noise_Tile image and SHALL NOT use `filter: url(#frost)` or `feTurbulence`.
2. THE Noise_Tile SHALL be tiled by CSS and SHALL be 256 px or smaller on each side.
3. THE Noise_Tile image and its code SHALL live inside `src/components/blood/`.
4. THE Noise_Tile SHALL be CC0 or generated by a script in `scripts/`.
5. THE Asset_Licence_Register SHALL record the source and licence of the Noise_Tile.
6. WHILE the Fright_Level is Lights_On_Level, THE page turn SHALL remain a cut and SHALL show no Page_Turn_Frost.
7. THE Night_Desk SHALL add no `getContext(` or `requestAnimationFrame` call outside the existing allowances in `src/components/blood/`.
8. THE existing motion audits and the canvas guard test SHALL pass.
9. THE Night_Desk SHALL keep the Initial_JS at or under 200 KB gzip.

### Requirement 11: Style scrollbars in older Safari

**User Story:** As a Safari user before version 18.2, I want the three themed scroll areas to look like they do elsewhere, so that the default scrollbar does not break the costume.

#### Acceptance Criteria

1. THE Night_Desk SHALL define a Scrollbar_Fallback for each of the three Scroll_Areas in `house.css`, `photos.css` and `room-plates.css`.
2. THE Scrollbar_Fallback SHALL take every colour and size from `--nd-` tokens.
3. THE existing `scrollbar-width` and `scrollbar-color` declarations SHALL remain.
4. WHERE the browser supports `scrollbar-width` and `scrollbar-color`, THE Night_Desk SHALL apply those declarations and SHALL NOT also apply the `::-webkit-scrollbar` rules in a way that overrides them.
5. THE Night_Desk test suite SHALL include a CSS test that each of the three files holds a Scrollbar_Fallback.
6. THE existing `npm run lint:tokens` check SHALL pass.

### Requirement 12: Tidy the phone Search Door

**User Story:** As a phone user, I want a compact, even search door, so that the form has no large gaps and the scenery stays off the board.

#### Acceptance Criteria

1. WHILE the viewport is below the Narrow_Breakpoint, THE Search_Door SHALL remove the empty band of about 60 px between the destination field and the "Arriving, leaving" group.
2. THE Search_Door SHALL render the Check-in and Check-out Date_Fields with equal width at every viewport width.
3. THE Search_Door SHALL place the calendar button on its own row or beside both Date_Fields, so that it does not narrow one Date_Field.
4. WHILE the viewport is at or above the Narrow_Breakpoint, THE Search_Door SHALL reduce the empty band between the Search_Door_Board and the "Where" field.
5. WHILE the viewport is below the Narrow_Breakpoint, THE Search_Door SHALL place the Handprint so that its box does not intersect the Search_Door_Board box or the moon.
6. WHILE the Fright_Level is Lights_On_Level, THE Search_Door SHALL show no Handprint.
7. THE Handprint SHALL remain non-interactive, SHALL NOT cover content and SHALL be hidden from assistive technology.
8. THE Search_Door SHALL keep the destination, dates and guests data raked into the board unchanged.
9. THE Search_Door SHALL keep every control reachable by keyboard in the same order.

### Requirement 13: Show the rates sooner on the phone Room Door

**User Story:** As a phone user, I want the room rates on the first screen, so that the Gashes do not push "Check rates" below the fold.

#### Acceptance Criteria

1. WHILE the viewport is below the Narrow_Breakpoint, THE Room_Door SHALL render the Gashes at a smaller height than at the Narrow_Breakpoint and above.
2. WHILE the viewport is below the Narrow_Breakpoint, THE Room_Door SHALL render the same number of Gashes and the same photographs as above the Narrow_Breakpoint.
3. WHILE the viewport is 375 px wide and 659 px high, THE Rates_Heading SHALL lie within the first viewport.
4. THE Room_Door SHALL change only the height of the Gashes and SHALL NOT crop a hotel photograph differently from its stored crop rule.
5. THE Night_Desk SHALL draw nothing over a hotel's photograph and SHALL add no invented text to a hotel's text.
6. THE Gashes SHALL keep their keyboard behaviour and accessible names.
7. THE Gashes SHALL take their new height from an existing `--nd-` token or from a token request recorded in `docs/handoff/token-requests.md`.

### Requirement 14: Keep the sound status on one header row

**User Story:** As a phone user, I want the header to stay on one row when sound changes status, so that a status message does not wrap the header onto a second row.

#### Acceptance Criteria

1. WHILE the viewport is 320 px wide, THE Header SHALL render on one row when a Sound_Status message is present.
2. THE Header SHALL show the Sound_Status message visually hidden and SHALL name the same state on the sound button's accessible name, or SHALL place the message so that it does not wrap the Header.
3. WHEN the Sound_Status changes, THE Night_Desk SHALL announce the new status to assistive technology.
4. THE Header SHALL keep the brand lamp reachable and operable at every Fright_Level.
5. THE Night_Desk copy for the Sound_Status SHALL follow the `copy-voice` steering file.

### Requirement 15: Layout checks at phone widths

**User Story:** As a maintainer, I want automated layout checks at phone widths, so that the phone fixes in Requirements 6, 12, 13 and 14 stay fixed.

#### Acceptance Criteria

1. THE Night_Desk test suite SHALL include e2e layout tests at 320, 375 and 412 px widths in fixture mode.
2. THE layout tests SHALL assert no horizontal overflow on the Search_Door, the results page and the Room_Door.
3. THE layout tests SHALL assert that the Check-in and Check-out widths are equal.
4. THE layout tests SHALL assert that the Handprint box does not intersect the Search_Door_Board box.
5. THE layout tests SHALL assert that the Rates_Heading lies within the first viewport on the Room_Door.
6. THE layout tests SHALL assert that the Header renders on one row.
7. THE layout tests SHALL run axe at Lights_On_Level and Witching_Hour_Level and SHALL report zero serious or critical violations.
8. THE layout tests SHALL run with `FIXTURE_MODE="true"` and SHALL NOT call the live partner API.
9. THE layout tests SHALL use an injected or controlled clock and SHALL NOT depend on the network.

### Requirement 16: WebKit smoke coverage on main

**User Story:** As a maintainer, I want a WebKit check before each deploy, so that the 3D Hall and the booking flow are tested in a real WebKit engine.

#### Acceptance Criteria

1. THE Playwright configuration SHALL define the WebKit_Smoke_Project.
2. THE WebKit_Smoke_Project SHALL walk the main flow from session to the Deed of stay at Lights_On_Level and at Witching_Hour_Level in fixture mode.
3. THE WebKit_Smoke_Project SHALL include a Hall screenshot check at Witching_Hour_Level.
4. THE CI_Workflow SHALL run the WebKit_Smoke_Project on a macOS runner only on a push to `main`, and before the Deploy_Workflow deploys.
5. THE CI_Workflow SHALL NOT run the WebKit_Smoke_Project on a pull request or on any branch other than `main`.
6. THE CI_Workflow SHALL keep the existing Chromium suite on pull requests and other branches.
7. IF the WebKit_Smoke_Project fails, THEN THE Deploy_Workflow SHALL NOT run the deploy.
8. THE WebKit_Smoke_Project SHALL install only the WebKit browser that it needs on the macOS runner.
9. THE WebKit_Smoke_Project SHALL run with `FIXTURE_MODE="true"` and SHALL NOT call the live partner API or Stripe.
10. THE WebKit_Smoke_Project SHALL NOT run on a Windows machine as evidence of Safari behaviour, because Playwright's WebKit on Windows cannot draw 3D transforms and has no Web Audio.
11. THE existing `stripe-test` Playwright project and the second preview server setup SHALL keep working.
12. THE Playwright configuration SHALL NOT change the CI worker count for the Chromium suite.

### Requirement 17: Record the owner steps

**User Story:** As the owner, I want the work that only I can do written down, so that the font fallback and the device pass are not lost or attempted by an agent.

#### Acceptance Criteria

1. THE Owner_Steps_Record SHALL list the fallback font metric overrides for the four font families as an owner step, with the reason that `src/theme/fonts.css` is read-only.
2. THE Owner_Steps_Record SHALL list one manual pass on a real Mac in Safari, an iPhone and an Android phone at both Fright_Levels.
3. THE manual pass entry SHALL list what to record: the Hall, the page turn frame rate, sound after backgrounding, and autofill on the ledger.
4. THE Night_Desk implementation SHALL NOT edit `src/theme/fonts.css`, `src/theme/fonts/`, `src/theme/tokens.css` or `src/theme/tokens.ts`.
5. WHEN a task in this spec completes, THE `status.md` steering file SHALL be updated with the task result and the open owner steps.
6. THE out-of-scope items (`zod/mini`, canvas pause off screen, Firefox) SHALL be recorded in the plan and SHALL NOT be implemented.

### Requirement 18: Preserve the product and security rules

**User Story:** As the owner, I want these fixes to keep the product principles and security posture, so that performance and layout work does not break the costume rules or the CSP.

#### Acceptance Criteria

1. THE Night_Desk SHALL keep every costume mechanic driven by a real booking field.
2. THE Night_Desk SHALL keep the booking flow free of any block, delay or fake step caused by the changes in this spec.
3. THE Night_Desk SHALL keep the Content Security Policy in `public/_headers` to the origins already allowed, apart from changes that the preconnect and preload links in Requirement 2 need.
4. IF a change in this spec needs a new origin in the Content Security Policy, THEN THE change SHALL stop and record the need as an owner question.
5. THE Night_Desk SHALL add no secret, key-shaped string, `.dev.vars` content or private hostname to any file in this spec's diff.
6. THE Night_Desk SHALL keep `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:worker` and `npm run test:e2e` clean after each task.
7. THE Night_Desk test suite SHALL NOT delete or weaken an existing test to make a task pass.
8. THE Night_Desk SHALL log no browser console error or warning at `/`, `/results`, `/hotel/:id` and `/gallery` in the Chromium e2e run.
9. WHEN a test uses fast-check, THE test SHALL seed a failure into a regression case.
10. WHERE a requirement adds a property test, THE test SHALL carry the tag comment `// Feature: frontend-review-followups, Property N: <title>` and run at least 100 times.

### Requirement 19: Parse and print round-trip for the headers rule

**User Story:** As a maintainer, I want the `_headers` parser used by the cache test to round-trip, so that the test does not pass on a misread file.

#### Acceptance Criteria

1. THE headers test helper SHALL parse the text of `public/_headers` into a list of path rules, each with its header lines.
2. THE headers test helper SHALL print a parsed list of path rules back into `_headers` text.
3. FOR ALL valid lists of path rules, parsing the printed text SHALL produce a list equal to the original list (round-trip property).
4. IF the `_headers` text contains a line that is neither a path, a header line, a comment nor blank, THEN THE headers test helper SHALL return a descriptive error that names the line number.
5. THE headers test helper SHALL live in a test file next to the test of Requirement 1, criterion 6.
