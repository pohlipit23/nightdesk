import { DurableObject } from "cloudflare:workers";
import type { FieldDef, SaveContactRequest, SaveTravelersRequest, AcknowledgePriceRequest, BeginPaymentRequest } from "../../shared/schemas/stay";
import { dueAtHotelLines } from "../../shared/price-breakdown";
import { buildCacheKey, getDefaultCacheStore, resolveProperty, type CacheStore } from "../lib/cache";
import { paymentProviderOf } from "../lib/config";
import { defaultClientFactory } from "../lib/partner-context";
import { createPaymentGateway } from "../payment";
import type { Env } from "../lib/session";
import type { PartnerCallContext, PartnerClient } from "../partner/partner-client";
import { registryName, type CreateStayCommand, type StayResult, type StaySessionApi } from "./api";
import { createSerial, type Serial } from "./serial";
import { createStayService, type HotelFacts, type StayService } from "./stay-service";
import { createDurableStore } from "./store";

const noCache: CacheStore = {
  get: async () => undefined,
  put: async () => undefined,
};

function cacheStore(): CacheStore {
  try {
    return getDefaultCacheStore();
  } catch {
    return noCache;
  }
}

async function sha256Hex(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

// The hotel name and the due-at-hotel lines through the same property cache as GET /api/properties/:id, with brief
// 05's dueAtHotelLines, so the payment page lists exactly what the room door listed (R06.10.6).
async function readHotelFacts(partner: PartnerClient, id: string, ctx: PartnerCallContext): Promise<HotelFacts> {
  const key = buildCacheKey("property", { id, language: ctx.language });
  const { content } = await resolveProperty(cacheStore(), partner, key, { now: () => Date.now() }, { id, ctx: { language: ctx.language } });
  return { name: content.name, dueAtHotel: dueAtHotelLines(content) };
}

// One object per stay (idFromName(stayId)), SQLite-backed. A thin wrapper: the store over its storage, the partner
// client for FIXTURE_MODE, the serial lock and the service. Every mutating call and the alarm run inside the lock, so
// partner calls for one stay never overlap (R06.1.5). Helpers are #private so they are not part of the RPC surface.
export class StaySession extends DurableObject<Env> implements StaySessionApi {
  #serial: Serial = createSerial();
  #service: StayService;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const partner = defaultClientFactory(env);
    const registry = (owner: string) => env.STAY_REGISTRY.get(env.STAY_REGISTRY.idFromName(registryName(owner)));
    const gateway = createPaymentGateway(env);
    this.#service = createStayService({
      store: createDurableStore(ctx.storage),
      partner,
      now: () => Date.now(),
      genId: () => crypto.randomUUID(),
      digest: sha256Hex,
      scheduleAlarm: (at) => ctx.storage.setAlarm(at),
      // State names and the correlation id only (R06.9.3).
      log: (entry) => console.log(JSON.stringify(entry)),
      registry: {
        setExpiry: async (stayId, owner, expiresAt, now) => registry(owner).setExpiry(stayId, expiresAt, now),
        close: async (stayId, owner, now) => {
          await registry(owner).close(stayId, now);
        },
      },
      readHotel: (id, pctx) => readHotelFacts(partner, id, pctx),
      // An unknown setting reads as `none`: no payment path opens on a typo.
      paymentProvider: paymentProviderOf(env),
      // Fixture gateway in fixture mode; Stripe only with a test key. Absent otherwise, and payment is then unavailable.
      ...(gateway === undefined ? {} : { payment: gateway }),
    });
  }

  create(cmd: CreateStayCommand): Promise<StayResult> {
    return this.#serial.run(() => this.#service.create(cmd));
  }

  // Reads the last persisted record without waiting for the lock.
  async get(owner: string): Promise<StayResult> {
    return this.#service.get(owner);
  }

  fields(owner: string, correlationId: string): Promise<StayResult<FieldDef[]>> {
    return this.#serial.run(() => this.#service.fields(owner, correlationId));
  }

  saveTravelers(owner: string, body: SaveTravelersRequest, correlationId: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.saveTravelers(owner, body, correlationId));
  }

  saveContact(owner: string, body: SaveContactRequest, correlationId: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.saveContact(owner, body, correlationId));
  }

  prebook(owner: string, correlationId: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.prebook(owner, correlationId));
  }

  acknowledge(owner: string, body: AcknowledgePriceRequest, correlationId: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.acknowledge(owner, body, correlationId));
  }

  beginPayment(owner: string, body: BeginPaymentRequest, correlationId: string, returnOrigin?: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.beginPayment(owner, body, correlationId, returnOrigin));
  }

  checkPayment(owner: string, correlationId: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.checkPayment(owner, correlationId));
  }

  restartPayment(owner: string, correlationId: string): Promise<StayResult> {
    return this.#serial.run(() => this.#service.restartPayment(owner, correlationId));
  }

  async alarm(): Promise<void> {
    await this.#serial.run(() => this.#service.alarm());
  }
}
