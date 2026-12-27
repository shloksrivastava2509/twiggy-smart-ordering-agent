import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignupScreen } from "@/components/account/SignupScreen";
import { currentUserId } from "../session";

export const metadata: Metadata = { title: "Sign up" };

export default async function SignupPage() {
  if (await currentUserId()) redirect("/chat");
  return <SignupScreen />;
}
