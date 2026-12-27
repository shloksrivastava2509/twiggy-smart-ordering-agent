import { redirect } from "next/navigation";
import { currentUserId } from "./session";

/** The front door: a signed-in user goes to the chat, a visitor to log in. */
export default async function Home() {
  redirect((await currentUserId()) ? "/chat" : "/login");
}
