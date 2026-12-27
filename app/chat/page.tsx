import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { ChatScreen } from "@/components/chat/ChatScreen";
import { getDb } from "@/lib/db/client";
import { getProfile } from "@/lib/domain/users";
import { currentUserId } from "../session";

export const metadata: Metadata = { title: "Chat with Genie" };

// Lets the dock use the iPhone's safe area (env(safe-area-inset-bottom)).
export const viewport: Viewport = { viewportFit: "cover" };

export default async function ChatPage() {
  const userId = await currentUserId();
  if (!userId) redirect("/login?next=/chat");
  // For the greeting and the header: name, address and the profile chips.
  const profile = await getProfile(getDb(), userId);
  return (
    <ChatScreen
      profile={{
        id: profile.id,
        name: profile.name,
        city: profile.city,
        addressLine: profile.address_line,
        diet: profile.diet,
        allergens: profile.allergens,
        budgetInr: profile.budget_inr,
      }}
    />
  );
}
