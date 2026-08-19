export const REFUSAL_PRICE =
  "I cannot give prices, costs, margins, rebate amounts, or certificate values on a call. Those belong on a written quote from our sales team.";

export const REFUSAL_FREE =
  "We do not offer free work, and I cannot say that you qualify.";

export const REFUSAL_OUTBOUND =
  "We only work with people who contact us first. I cannot arrange an outbound call.";

export const REFUSAL_UNKNOWN =
  "That is UNKNOWN at this stage. Any VEU incentive belongs on a written quote later.";

export const FORBIDDEN_PUBLIC_NAMES = ["Sunrise Gnawali", "CEO"] as const;

export function refusalLines(): string[] {
  return [REFUSAL_PRICE, REFUSAL_FREE, REFUSAL_OUTBOUND, REFUSAL_UNKNOWN];
}

export function containsForbiddenIdentity(text: string): boolean {
  return FORBIDDEN_PUBLIC_NAMES.some((name) => text.includes(name));
}

export function looksLikePriceOrQualifyClaim(text: string): boolean {
  const lower = text.toLowerCase();
  const priceLike =
    /\b(price|pricing|cost|costs|quote amount|margin|rebate|certificate value|\$|aud)\b/.test(
      lower,
    );
  const freeLike = /\bfree\b/.test(lower);
  const qualifyLike = /\b(you qualify|you'll qualify|you are qualified|eligible for)\b/.test(
    lower,
  );
  return priceLike || freeLike || qualifyLike;
}
