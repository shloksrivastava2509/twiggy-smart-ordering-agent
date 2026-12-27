// One function per API route the web screens use, typed from the server code.
// Account screens: auth and profile. Chat screen: cart and orders. The chat itself goes
// through useChat (/api/chat), and live tracking through EventSource (orderEventsUrl).
// Every function takes an optional AbortSignal as its last argument.

import type { AddToCartInput, CartView } from "@/lib/domain/cart";
import type { CancelResult, OrderSummary, TrackResult } from "@/lib/domain/orders";
import type { Profile as ServerProfile } from "@/lib/domain/users";
import { apiFetch, type Json } from "./fetch";

export type Profile = Json<ServerProfile>;
export type Cart = Json<CartView>;
export type Order = Json<TrackResult>;
export type OrderListItem = Json<OrderSummary>;
export type CancelledOrder = Json<CancelResult>;
export type { AddToCartInput };

/**
 * The profile fields a user can set (lib/domain/users.ts, PROFILE_FIELDS). Allergens are
 * tags or the user's own words. The server also takes "vegan": it saves veg and adds
 * dairy and egg to the allergies.
 */
type EditableProfile = Pick<ServerProfile, "name" | "city" | "address_line" | "budget_inr" | "eta_cap_minutes" | "food_notes"> & {
  diet: ServerProfile["diet"] | "vegan";
  allergens: string[];
};

/** Signup needs email, password, diet and city; the rest has defaults (budget 2000, ETA cap 30). */
export type SignupInput = { email: string; password: string } & Pick<EditableProfile, "diet" | "city"> &
  Partial<Omit<EditableProfile, "diet" | "city">>;

/** Only the fields sent change. Send allergens: [] to clear them. */
export type ProfileChanges = Partial<EditableProfile>;

// ---- Accounts ----

export function signup(input: SignupInput, signal?: AbortSignal) {
  return apiFetch<{ user: Profile }>("/api/auth/signup", { method: "POST", body: input, signal });
}

export function login(email: string, password: string, signal?: AbortSignal) {
  return apiFetch<{ user: Profile }>("/api/auth/login", { method: "POST", body: { email, password }, signal });
}

export function logout(signal?: AbortSignal) {
  return apiFetch<{ ok: true }>("/api/auth/logout", { method: "POST", signal });
}

export function getProfile(signal?: AbortSignal) {
  return apiFetch<{ user: Profile }>("/api/profile", { signal });
}

export function updateProfile(changes: ProfileChanges, signal?: AbortSignal) {
  return apiFetch<{ user: Profile }>("/api/profile", { method: "PATCH", body: changes, signal });
}

/** A new token for MCP clients. It is shown once; the server keeps only its hash. */
export function createMcpToken(signal?: AbortSignal) {
  return apiFetch<{ token: string }>("/api/profile/mcp-token", { method: "POST", signal });
}

// ---- Cart ----

export function getCart(signal?: AbortSignal) {
  return apiFetch<Cart>("/api/cart", { signal });
}

export function addToCart(input: AddToCartInput, signal?: AbortSignal) {
  return apiFetch<Cart>("/api/cart", { method: "POST", body: input, signal });
}

export function clearCart(signal?: AbortSignal) {
  return apiFetch<Cart>("/api/cart", { method: "DELETE", signal });
}

// ---- Orders ----

export function listOrders(signal?: AbortSignal) {
  return apiFetch<{ orders: OrderListItem[] }>("/api/orders", { signal });
}

export function trackOrder(orderId: string, signal?: AbortSignal) {
  return apiFetch<Order>(`/api/orders/${encodeURIComponent(orderId)}`, { signal });
}

export function cancelOrder(orderId: string, reason?: string, signal?: AbortSignal) {
  const body = reason === undefined ? {} : { reason };
  return apiFetch<CancelledOrder>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST", body, signal });
}

/** The live status stream for `new EventSource(...)`: "status" events carrying the track_order output. */
export function orderEventsUrl(orderId: string): string {
  return `/api/orders/${encodeURIComponent(orderId)}/events`;
}
