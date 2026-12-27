import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfileScreen } from "@/components/account/ProfileScreen";
import { currentUserId } from "../session";

export const metadata: Metadata = { title: "Your profile" };

export default async function ProfilePage() {
  if (!(await currentUserId())) redirect("/login?next=/profile");
  return <ProfileScreen />;
}
