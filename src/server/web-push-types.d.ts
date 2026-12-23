/** The one function of the library that is used. It ships without types. */
declare module "web-push" {
  type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
  type Options = {
    vapidDetails: { subject: string; publicKey: string; privateKey: string };
    TTL: number;
    urgency: "very-low" | "low" | "normal" | "high";
  };
  type Request = { method: "POST"; headers: Record<string, string | number>; body: Buffer; endpoint: string };
  export function generateRequestDetails(to: Subscription, payload: string, options: Options): Request;
}
