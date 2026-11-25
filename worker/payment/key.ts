// Night Desk takes Stripe test mode only (spec 08). A key of any other shape is refused wherever it is read, so a live
// key can neither be used nor, through health, be echoed: callers report the setting's name and never its value.
const TEST_KEY = /^(?:sk|rk)_test_[A-Za-z0-9]{8,}$/;

export function isStripeTestKey(value: unknown): value is string {
  return typeof value === "string" && TEST_KEY.test(value);
}
