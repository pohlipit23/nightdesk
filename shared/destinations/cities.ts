// City_Data for the destination pages (.kiro/specs/destination-pages-seo, design component 1, amended
// 2026-12-02, owner, round 3). Our own text, parsed by a zod schema at load, so a missing field or a bad URL
// fails the tests and the build.
//
// Research rule: every figure in an FAQ answer is the `amount` of one of that entry's sources, an Official_Source
// fetched on `checkedOn`. An amount that could not be confirmed on an official page is null, and the answer
// says ASK_HOTEL with no figure.
//
// Owner rulings recorded in the spec: the twelve partner place ids are committed (looked up from staging by
// scripts/sample-hotels.mjs on 2026-12-03); `sample-hotels.json` holds real hotel names, plain facts, partner
// property ids and hotlinked i.travelapi.com photo URLs, and never a price. Seattle shows three hotels.
import { z } from "zod";
import sampleHotelsFile from "./sample-hotels.json";

/** Said, with no figure, by an answer whose sources have no confirmed amount. */
export const ASK_HOTEL = "The desk could not confirm this from an official source. Ask the hotel before you book.";

const HttpsUrl = z.url().refine((u) => u.startsWith("https://"), "must be https");

export const FeeFactSchema = z.strictObject({
  label: z.string().min(1),
  /** As printed by the source; null = not confirmed, the answer says ASK_HOTEL. */
  amount: z.string().min(1).nullable(),
  appliesTo: z.string().min(1),
  sourceName: z.string().min(1),
  sourceUrl: HttpsUrl,
  checkedOn: z.iso.date(),
});
export type FeeFact = z.infer<typeof FeeFactSchema>;

export const SampleAddressSchema = z.strictObject({
  street: z.string().min(1).max(160),
  locality: z.string().min(1).max(80).nullable(),
  postalCode: z.string().min(1).max(12).nullable(),
});
export type SampleAddress = z.infer<typeof SampleAddressSchema>;

export const SampleHotelSchema = z.strictObject({
  propertyId: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  name: z.string().min(1).max(120),
  star: z.number().min(0).max(5).nullable(),
  /** The short form only (owner, 2026-12-02): street, locality, postcode. */
  address: SampleAddressSchema.nullable(),
  guestRating: z.strictObject({ overall: z.number().min(0), count: z.number().int().min(0) }).nullable(),
  photoUrl: z.url().refine((u) => {
    const x = new URL(u);
    return x.protocol === "https:" && x.host === "i.travelapi.com";
  }, "must be https on i.travelapi.com"),
});
export type SampleHotel = z.infer<typeof SampleHotelSchema>;

export const FAQ_TOPICS = ["tax", "fees", "cancellation", "other"] as const;

/**
 * Money amounts and percentages in a text: a currency symbol or code next to digits ("€3.25", "AED 7",
 * "$1.50"), or digits followed by a percent sign or "percent" ("20%", "7 percent").
 */
const FIGURE = /[$€£¥]\s?\d+(?:,\d{3})*(?:\.\d+)?|\b(?:AED|USD|GBP|EUR|SGD|THB|JPY|MYR|AUD|RM)\s?\d+(?:,\d{3})*(?:\.\d+)?|\d+(?:,\d{3})*(?:\.\d+)?\s?(?:%|percent\b|per cent\b)/g;
const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

export function figuresIn(text: string): string[] {
  return (text.match(FIGURE) ?? []).map(squash);
}

/**
 * The research rule for one FAQ answer: every figure in it is printed in the `amount` of one of its sources,
 * and an answer whose sources are all unconfirmed states no figure and says ASK_HOTEL.
 */
export function figureRuleProblem(e: { a: string; sources: readonly FeeFact[] }): string | null {
  const amounts = e.sources.map((s) => s.amount).filter((a): a is string => a !== null).map(squash);
  for (const figure of figuresIn(e.a)) {
    if (!amounts.some((a) => a.includes(figure))) return `"${figure}" is in no source amount`;
  }
  if (e.sources.length > 0 && amounts.length === 0 && !e.a.includes(ASK_HOTEL)) return "an unconfirmed answer must say ASK_HOTEL";
  return null;
}

export const FaqEntrySchema = z
  .strictObject({
    q: z.string().min(1).max(90),
    a: z.string().min(1).max(320),
    topic: z.enum(FAQ_TOPICS),
    sources: z.array(FeeFactSchema),
  })
  .superRefine((e, ctx) => {
    const problem = figureRuleProblem(e);
    if (problem !== null) ctx.addIssue({ code: "custom", message: problem, path: ["a"] });
  });
export type FaqEntry = z.infer<typeof FaqEntrySchema>;

export const CitySchema = z.strictObject({
  slug: z.string().regex(/^[a-z]+(-[a-z]+)*$/),
  name: z.string().min(1),
  country: z.string().min(1),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  currency: z.string().min(1),
  localTime: z.string().min(1),
  sameAs: z.strictObject({ city: HttpsUrl, country: HttpsUrl }),
  placeId: z.string().regex(/^[0-9]{1,24}$/),
  intro: z.string().min(1).max(220),
  faq: z
    .array(FaqEntrySchema)
    .min(4)
    .max(5)
    .refine((f) => f.some((e) => e.topic === "tax" && e.sources.length > 0), "needs a tax entry with a source")
    .refine((f) => f.some((e) => e.topic === "cancellation"), "needs a cancellation entry"),
  tale: z.string().min(1).nullable(),
  /** Five, or three for Seattle (owner, 2026-12-03). */
  sampleHotels: z
    .array(SampleHotelSchema)
    .min(3)
    .max(5)
    .refine((hs) => new Set(hs.map((h) => h.propertyId)).size === hs.length, "property ids must be unique"),
  /** The day of the staging search the sample hotels come from. */
  sampleHotelsOn: z.iso.date(),
  title: z.string().min(1).max(60),
  description: z.string().min(120).max(160),
})
  // No real place, and no real hotel, is called haunted (security.md, product.md); only the labelled tale is invented.
  .refine((c) => !/haunt/i.test(JSON.stringify({ ...c, tale: null })), "only the tale may be invented, and nothing is called haunted");
export type City = z.infer<typeof CitySchema>;

export const CitiesSchema = z
  .array(CitySchema)
  .length(12)
  .refine((cs) => new Set(cs.map((c) => c.slug)).size === cs.length, "slugs must be unique");

export const SampleHotelsFileSchema = z.strictObject({
  cities: z.record(
    z.string(),
    z.strictObject({
      placeId: z.string().min(1),
      placeName: z.string().min(1),
      placeType: z.string().min(1),
      pulledOn: z.iso.date(),
      hotels: z.array(SampleHotelSchema),
    }),
  ),
});

const SAMPLES = SampleHotelsFileSchema.parse(sampleHotelsFile);

// ---------- Sources (all fetched and read on 2026-12-03) ----------

const CHECKED = "2026-12-03";
const fact = (label: string, amount: string | null, appliesTo: string, sourceName: string, sourceUrl: string): FeeFact => ({
  label,
  amount,
  appliesTo,
  sourceName,
  sourceUrl,
  checkedOn: CHECKED,
});

// ---------- Entries every city carries, worded for the city ----------

const arrivalFaq = (name: string, money: string): FaqEntry => ({
  q: `What do ${name} hotels charge on arrival?`,
  a: `Some ${name} hotels take a deposit or charge fees at the desk, in ${money}. Night Desk lists these on-site fees apart from the amount due now, so the total you pay online is the total charged online.`,
  topic: "fees",
  sources: [],
});

const cancellationFaq = (name: string): FaqEntry => ({
  q: `When does free cancellation end at a ${name} hotel?`,
  a: `Each ${name} rate shows its own free cancellation deadline, with the date and time, before you pay. After that deadline, the cost set out in the rate's cancellation terms applies.`,
  topic: "cancellation",
  sources: [],
});

const nonRefundableFaq = (name: string): FaqEntry => ({
  q: `Can I book a non-refundable rate at a ${name} hotel?`,
  a: `Yes. Night Desk shows non-refundable ${name} rates with their price and their terms. They cost the full price from the moment you book.`,
  topic: "cancellation",
  sources: [],
});

const intro = (name: string, extra: string): string =>
  `Search ${name} hotels and see the total, the taxes and the free cancellation deadline before you pay. ${extra}`;
const title = (name: string): string => `${name} Hotels: Tax, Fees and Cancellation - Night Desk`;
const description = (name: string, taxes: string): string =>
  `${name} hotels with the full price before you pay. ${taxes}, on-site fees and free cancellation, answered with their sources.`;
const wiki = (page: string): string => `https://en.wikipedia.org/wiki/${page}`;

function samplesFor(slug: string, placeId: string): Pick<City, "sampleHotels" | "sampleHotelsOn"> {
  const entry = SAMPLES.cities[slug];
  if (entry === undefined) throw new Error(`sample-hotels.json has no entry for ${slug}`);
  if (entry.placeId !== placeId) throw new Error(`sample-hotels.json place id for ${slug} differs from cities.ts`);
  return { sampleHotels: entry.hotels, sampleHotelsOn: entry.pulledOn };
}

type CityText = Omit<City, "sampleHotels" | "sampleHotelsOn">;
const city = (c: CityText): City => ({ ...c, ...samplesFor(c.slug, c.placeId) });

const UK_VAT = fact("VAT", "20%", "the standard rate, which applies to most goods and services", "GOV.UK, VAT rates", "https://www.gov.uk/vat-rates");
const UK_HOTEL_VAT = fact(
  "VAT on hotel accommodation",
  "Standard-rated",
  "sleeping accommodation in hotels, inns and similar establishments",
  "GOV.UK, Hotels, holiday accommodation and VAT (VAT Notice 709/3)",
  "https://www.gov.uk/guidance/hotels-holiday-accommodation-and-vat-notice-7093",
);
const UK_LEVY = fact(
  "Visitor levy",
  "No levy in force; the Visitor Levy Bill was introduced in the House of Commons",
  "overnight stays in England, if a mayor introduces a levy",
  "GOV.UK, New visitor levy powers to put money back into local communities",
  "https://www.gov.uk/government/news/new-visitor-levy-powers-to-put-money-back-into-local-communities",
);
const PARIS_TAX = fact(
  "Taxe de séjour with its additional taxes",
  "€3.25 (2 stars), €5.53 (3 stars), €8.45 (4 stars), €11.70 (5 stars), €15.93 (palace)",
  "per adult per night, from 1 January 2026",
  "Service-Public.fr, Évolution en 2026 de la taxe de séjour à Paris",
  "https://www.service-public.gouv.fr/particuliers/actualites/A17929",
);
const BERLIN_TAX = fact(
  "City Tax (Übernachtungsteuer)",
  "7.5% of the net price for the night (7,5 % des Nettoentgelts)",
  "the night itself, without extras such as breakfast; private and business stays",
  "Service-Portal Berlin, Übernachtungsteuer",
  "https://service.berlin.de/dienstleistung/326105/",
);
const TOKYO_TAX = fact(
  "Accommodation tax (宿泊税)",
  "¥100 (rate ¥10,000 or more, under ¥15,000), ¥200 (rate ¥15,000 or more), none under ¥10,000; from 1 April 2027: 3%, none under ¥13,000",
  "per person per night, by the rate per person per night",
  "Bureau of Taxation, Tokyo Metropolitan Government, accommodation tax",
  "https://www.tax.metro.tokyo.lg.jp/kazei/leisure/shuk/shukuhakusha",
);
const SG_GST = fact("GST", "9%", "most goods and services in Singapore", "IRAS, Current GST rates", "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/basics-of-gst/current-gst-rates");
const SG_SERVICE = fact(
  "Service charge",
  "typically at 10%",
  "hotel and food and beverage bills; GST is charged on the price plus the service charge",
  "IRAS, Hotel and Food & Beverage",
  "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/specific-business-sectors/hotel-and-food-beverage",
);
const TH_VAT = fact("VAT", "7 percent", "the general rate on goods and services", "The Revenue Department of Thailand, Value Added Tax", "https://www.rd.go.th/english/6043.html");
const MY_TOURISM = fact(
  "Tourism tax",
  null,
  "hotel stays in Malaysia, collected by the hotel",
  "Royal Malaysian Customs Department, MyTTx tourism tax",
  "https://www.myttx.customs.gov.my/",
);
const AU_GST = fact(
  "GST",
  "10%",
  "most goods and services sold or consumed in Australia",
  "Australian Taxation Office, Tax, Super + You: GST fast facts",
  "https://smallbusiness.taxsuperandyou.gov.au/goods-and-services-tax/fast-facts",
);
const DUBAI_FEE = fact(
  "Tourism Dirham Fee",
  "AED 7 to 20",
  "per room per night, by hotel category, for at most 30 consecutive nights",
  "The UAE Government portal, Where to stay in the UAE",
  "https://u.ae/en/information-and-services/visiting-and-exploring-the-uae/Arrival-and-accommodation/where-to-stay-in-the-uae",
);
const NYC_TAX = fact(
  "Hotel taxes and fee",
  "$1.50 per unit per day (New York State Hotel Unit Fee); three taxes and one fee",
  "hotel room rentals in New York City",
  "NYC Business, Hotel Room Occupancy Tax",
  "https://nyc-business.nyc.gov/nycbusiness/description/hotel-room-occupancy-tax",
);
const LA_TAX = fact(
  "Transient Occupancy Tax",
  "14%",
  "stays of 30 days or less in the City of Los Angeles",
  "City of Los Angeles Office of Finance, Transient Occupancy Tax requirements",
  "https://finance.lacity.gov/transient-occupancy-tax-requirements",
);
const WA_LODGING = fact(
  "Sales tax and lodging taxes",
  null,
  "hotel stays in Seattle",
  "Washington State Department of Revenue, Sales and use tax rates, lodging information and rates",
  "https://dor.wa.gov/taxes-rates",
);

export const CITIES: readonly City[] = CitiesSchema.parse([
  city({
    slug: "bangkok",
    name: "Bangkok",
    country: "Thailand",
    countryCode: "TH",
    currency: "Thai baht (THB)",
    localTime: "Indochina Time (UTC+7)",
    sameAs: { city: wiki("Bangkok"), country: wiki("Thailand") },
    placeId: "178236",
    intro: intro("Bangkok", "The desk keeps the river side of the house lit all night."),
    faq: [
      {
        q: "Is VAT charged on Bangkok hotel rooms?",
        a: "Yes. Thailand's VAT rate is 7 percent, and hotel stays are not among the services it exempts. Check whether a quoted Bangkok rate includes it. Night Desk shows every tax the hotel declares before you pay.",
        topic: "tax",
        sources: [TH_VAT],
      },
      arrivalFaq("Bangkok", "Thai baht"),
      cancellationFaq("Bangkok"),
      nonRefundableFaq("Bangkok"),
    ],
    tale: "On the Bangkok floor the night porter hears a boat engine at three every morning. The house has no river. He logs the time, and the engine is always a minute early.",
    title: title("Bangkok"),
    description: description("Bangkok", "VAT at 7 percent"),
  }),
  city({
    slug: "london",
    name: "London",
    country: "United Kingdom",
    countryCode: "GB",
    currency: "Pound sterling (GBP)",
    localTime: "GMT in winter, BST in summer",
    sameAs: { city: wiki("London"), country: wiki("United_Kingdom") },
    placeId: "178279",
    intro: intro("London", "The desk is open all night."),
    faq: [
      {
        q: "Do London hotel prices carry VAT?",
        a: "Yes. Hotel rooms in the UK are charged VAT at the standard rate, which is 20%. Night Desk shows every tax the hotel declares before you pay.",
        topic: "tax",
        sources: [UK_VAT, UK_HOTEL_VAT],
      },
      {
        q: "Does London have a tourist tax?",
        a: "Not yet. A Visitor Levy Bill that would let mayors in England charge a levy on overnight stays is before Parliament, and no levy is charged in London today. If a hotel adds a local charge, Night Desk lists it.",
        topic: "tax",
        sources: [UK_LEVY],
      },
      arrivalFaq("London", "pounds"),
      cancellationFaq("London"),
      nonRefundableFaq("London"),
    ],
    tale: "The fourth floor of the house looks out over a river that is on no map the clerk owns. On foggy nights a guest on that floor reports a tall figure on the far bank. The clerk notes it in the book each time. The figure is always reported a little nearer than the time before.",
    title: title("London"),
    description: description("London", "VAT, the visitor levy"),
  }),
  city({
    slug: "singapore",
    name: "Singapore",
    country: "Singapore",
    countryCode: "SG",
    currency: "Singapore dollar (SGD)",
    localTime: "Singapore Time (UTC+8)",
    sameAs: { city: wiki("Singapore"), country: wiki("Singapore") },
    placeId: "3168",
    intro: intro("Singapore", "The ++ is explained below, with its sources."),
    faq: [
      {
        q: "What does ++ mean on Singapore hotel prices?",
        a: "It means service charge and GST are added to the price shown. Singapore hotels that add a service charge, typically at 10%, may show prices before GST, and GST of 9% is charged on the price plus the service charge. Night Desk shows the total before you pay.",
        topic: "tax",
        sources: [SG_SERVICE, SG_GST],
      },
      arrivalFaq("Singapore", "Singapore dollars"),
      cancellationFaq("Singapore"),
      nonRefundableFaq("Singapore"),
    ],
    tale: "The Singapore floor is kept at exactly the right temperature. Nobody has found the thermostat. The night clerk leaves it a note of thanks each evening, and in the morning the note is gone.",
    title: title("Singapore"),
    description: description("Singapore", "Service charge and GST"),
  }),
  city({
    slug: "new-york",
    name: "New York",
    country: "United States",
    countryCode: "US",
    currency: "US dollar (USD)",
    localTime: "Eastern Time (UTC-5, UTC-4 in summer)",
    sameAs: { city: wiki("New_York_City"), country: wiki("United_States") },
    placeId: "178293",
    intro: intro("New York", "Three taxes and a fee, explained below with their source."),
    faq: [
      {
        q: "What taxes apply to a New York hotel room?",
        a: "New York City hotel rooms carry three taxes and one fee: the city Hotel Room Occupancy Tax, New York State sales tax, New York City sales tax and the New York State hotel unit fee of $1.50 per unit per day. Night Desk shows every tax the hotel declares before you pay.",
        topic: "tax",
        sources: [NYC_TAX],
      },
      arrivalFaq("New York", "US dollars"),
      cancellationFaq("New York"),
      nonRefundableFaq("New York"),
    ],
    tale: "A guest on the New York floor once asked for a wake-up call at four in the morning. The desk has no record of placing it. The guest says the voice on the line knew the room number before they did.",
    title: title("New York"),
    description: description("New York", "Hotel room occupancy tax, sales tax"),
  }),
  city({
    slug: "berlin",
    name: "Berlin",
    country: "Germany",
    countryCode: "DE",
    currency: "Euro (EUR)",
    localTime: "CET (UTC+1), CEST (UTC+2) in summer",
    sameAs: { city: wiki("Berlin"), country: wiki("Germany") },
    placeId: "179892",
    intro: intro("Berlin", "The City Tax is explained below, with its source."),
    faq: [
      {
        q: "Does Berlin have a city tax on hotels?",
        a: "Yes. Berlin's City Tax (Übernachtungsteuer) is 7.5% of the net price of the night, without extras such as breakfast. It applies to private and business stays. Night Desk shows every tax the hotel declares before you pay.",
        topic: "tax",
        sources: [BERLIN_TAX],
      },
      arrivalFaq("Berlin", "euros"),
      cancellationFaq("Berlin"),
      nonRefundableFaq("Berlin"),
    ],
    tale: "The lift on the Berlin floor sometimes stops at a level marked with a dash. The doors open on a hallway that smells of fresh paint. The clerk notes that it has been painted every night for years.",
    title: title("Berlin"),
    description: description("Berlin", "The City Tax at 7.5%"),
  }),
  city({
    slug: "sydney",
    name: "Sydney",
    country: "Australia",
    countryCode: "AU",
    currency: "Australian dollar (AUD)",
    localTime: "AEST (UTC+10), AEDT (UTC+11) in summer",
    sameAs: { city: wiki("Sydney"), country: wiki("Australia") },
    placeId: "178312",
    intro: intro("Sydney", "The desk keeps harbour hours, which is to say all of them."),
    faq: [
      {
        q: "Is GST charged on Sydney hotel rooms?",
        a: "Usually, yes. GST in Australia is a 10% tax on most goods and services, and hotel rooms are not among the listed exceptions. Night Desk shows every tax the hotel declares before you pay.",
        topic: "tax",
        sources: [AU_GST],
      },
      arrivalFaq("Sydney", "Australian dollars"),
      cancellationFaq("Sydney"),
      nonRefundableFaq("Sydney"),
    ],
    tale: "Room keys on the Sydney floor come back to the desk wet with salt water. No guest admits to swimming. The clerk dries them and hangs them up.",
    title: title("Sydney"),
    description: description("Sydney", "GST at 10%"),
  }),
  city({
    slug: "kuala-lumpur",
    name: "Kuala Lumpur",
    country: "Malaysia",
    countryCode: "MY",
    currency: "Malaysian ringgit (MYR)",
    localTime: "Malaysia Time (UTC+8)",
    sameAs: { city: wiki("Kuala_Lumpur"), country: wiki("Malaysia") },
    placeId: "180008",
    intro: intro("Kuala Lumpur", "The desk is open all night."),
    faq: [
      {
        q: "Do Kuala Lumpur hotels charge a tourism tax?",
        a: `Malaysia charges a tourism tax on hotel stays, collected by the hotel. ${ASK_HOTEL}`,
        topic: "tax",
        sources: [MY_TOURISM],
      },
      arrivalFaq("Kuala Lumpur", "ringgit"),
      cancellationFaq("Kuala Lumpur"),
      nonRefundableFaq("Kuala Lumpur"),
    ],
    tale: "The Kuala Lumpur floor has one more door than it has rooms. The housekeeper counts them twice a night. The number is the same both times, and wrong both times.",
    title: title("Kuala Lumpur"),
    description: description("Kuala Lumpur", "The tourism tax"),
  }),
  city({
    slug: "paris",
    name: "Paris",
    country: "France",
    countryCode: "FR",
    currency: "Euro (EUR)",
    localTime: "CET (UTC+1), CEST (UTC+2) in summer",
    sameAs: { city: wiki("Paris"), country: wiki("France") },
    placeId: "179898",
    intro: intro("Paris", "The desk explains the taxe de séjour by the star."),
    faq: [
      {
        q: "Does Paris have a tourist tax?",
        a: "Yes. In 2026 the Paris taxe de séjour, with its additional taxes, is €3.25 per adult per night at a 2-star hotel, €5.53 at 3 stars, €8.45 at 4 stars, €11.70 at 5 stars and €15.93 at a palace. Night Desk lists it when the hotel declares it.",
        topic: "tax",
        sources: [PARIS_TAX],
      },
      arrivalFaq("Paris", "euros"),
      cancellationFaq("Paris"),
      nonRefundableFaq("Paris"),
    ],
    tale: "Every night on the Paris floor a breakfast tray appears outside a room nobody booked. The coffee is still warm. The desk sends it back, and the kitchen says it never made it.",
    title: title("Paris"),
    description: description("Paris", "The taxe de séjour"),
  }),
  city({
    slug: "tokyo",
    name: "Tokyo",
    country: "Japan",
    countryCode: "JP",
    currency: "Japanese yen (JPY)",
    localTime: "Japan Standard Time (UTC+9)",
    sameAs: { city: wiki("Tokyo"), country: wiki("Japan") },
    placeId: "179900",
    intro: intro("Tokyo", "The accommodation tax is worked out per person, as Tokyo does."),
    faq: [
      {
        q: "Does Tokyo charge an accommodation tax?",
        a: "Yes. Tokyo charges ¥100 per person per night when the rate is ¥10,000 or more but under ¥15,000, and ¥200 from ¥15,000. Rates under ¥10,000 pay none. From 1 April 2027 the tax becomes 3%, with none under ¥13,000.",
        topic: "tax",
        sources: [TOKYO_TAX],
      },
      arrivalFaq("Tokyo", "yen"),
      cancellationFaq("Tokyo"),
      nonRefundableFaq("Tokyo"),
    ],
    tale: "The slippers outside the Tokyo rooms are found turned to face the doors each morning. Housekeeping turns them back. By midnight they face the doors again.",
    title: title("Tokyo"),
    description: description("Tokyo", "The accommodation tax"),
  }),
  city({
    slug: "los-angeles",
    name: "Los Angeles",
    country: "United States",
    countryCode: "US",
    currency: "US dollar (USD)",
    localTime: "Pacific Time (UTC-8, UTC-7 in summer)",
    sameAs: { city: wiki("Los_Angeles"), country: wiki("United_States") },
    placeId: "178280",
    intro: intro("Los Angeles", "The desk works late, as Los Angeles does."),
    faq: [
      {
        q: "What is the hotel tax in Los Angeles?",
        a: "The City of Los Angeles charges a Transient Occupancy Tax of 14% on stays of 30 days or less. Night Desk shows every tax the hotel declares before you pay.",
        topic: "tax",
        sources: [LA_TAX],
      },
      arrivalFaq("Los Angeles", "US dollars"),
      cancellationFaq("Los Angeles"),
      nonRefundableFaq("Los Angeles"),
    ],
    tale: "A car waits under a window of the Los Angeles floor every night with its engine running. The floor is on the ninth storey. The clerk has stopped mentioning it to guests.",
    title: title("Los Angeles"),
    description: description("Los Angeles", "The occupancy tax at 14%"),
  }),
  city({
    slug: "seattle",
    name: "Seattle",
    country: "United States",
    countryCode: "US",
    currency: "US dollar (USD)",
    localTime: "Pacific Time (UTC-8, UTC-7 in summer)",
    sameAs: { city: wiki("Seattle"), country: wiki("United_States") },
    placeId: "178307",
    intro: intro("Seattle", "The desk keeps the kettle on all night."),
    faq: [
      {
        q: "What taxes apply to a Seattle hotel room?",
        a: `Seattle hotel stays carry Washington sales tax and local lodging taxes. ${ASK_HOTEL}`,
        topic: "tax",
        sources: [WA_LODGING],
      },
      arrivalFaq("Seattle", "US dollars"),
      cancellationFaq("Seattle"),
      nonRefundableFaq("Seattle"),
    ],
    tale: "It rains on the Seattle floor, indoors, for about a minute after midnight. The carpet is dry by morning. The clerk keeps an umbrella behind the desk.",
    title: title("Seattle"),
    description: description("Seattle", "Sales tax, lodging taxes"),
  }),
  city({
    slug: "dubai",
    name: "Dubai",
    country: "United Arab Emirates",
    countryCode: "AE",
    currency: "UAE dirham (AED)",
    localTime: "Gulf Standard Time (UTC+4)",
    sameAs: { city: wiki("Dubai"), country: wiki("United_Arab_Emirates") },
    placeId: "553248635974547388",
    intro: intro("Dubai", "The Tourism Dirham is counted per room, per night."),
    faq: [
      {
        q: "What is the Tourism Dirham fee in Dubai?",
        a: "It is a fee Dubai hotels charge per room per night, from AED 7 to 20 by hotel category, for at most 30 consecutive nights. Night Desk lists it when the hotel declares it.",
        topic: "tax",
        sources: [DUBAI_FEE],
      },
      arrivalFaq("Dubai", "dirhams"),
      cancellationFaq("Dubai"),
      nonRefundableFaq("Dubai"),
    ],
    tale: "The sand that gathers under the Dubai doors is swept away at dawn. By dusk it is back, in a neat line, as if someone had poured it there on purpose.",
    title: title("Dubai"),
    description: description("Dubai", "The Tourism Dirham fee"),
  }),
]);

/** The city with this slug, or undefined. */
export function cityBySlug(slug: string): City | undefined {
  return CITIES.find((c) => c.slug === slug);
}

/** The latest `checkedOn` of a city's sources: "Facts last checked" and WebPage.dateModified. */
export function lastChecked(c: City): string {
  const dates = c.faq.flatMap((e) => e.sources.map((s) => s.checkedOn));
  return dates.reduce((a, b) => (b > a ? b : a), dates[0] ?? c.sampleHotelsOn);
}
